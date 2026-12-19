const CoinPlan = require("../../models/coinPlan.model");
const User = require("../../models/user.model");
const History = require("../../models/history.model");
const Setting = require("../../models/setting.model");
const mongoose = require("mongoose");
const axios = require("axios");
const generateHistoryUniqueId = require("../../util/generateHistoryUniqueId");
const { resolveCurrencyForCountry, calculateLocalizedPrice } = require("../../util/currencyHelper");

/** Canonical value stored in history when purchase is Apple IAP (app may send any listed alias). */
const GATEWAY_IN_APP_PURCHASE = "In App Purchase";

const IAP_GATEWAY_ALIASES = new Set([
  "in app purchase",
  "in_app_purchase",
  "inapppurchase",
  "iap",
  "apple iap",
  "apple",
  "app store",
  "appstore",
  "ios",
  "ios_iap",
  "ios in app purchase",
]);

function normalizePaymentGateway(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const lower = s.toLowerCase().replace(/\s+/g, " ").trim();
  const compact = lower.replace(/[\s_-]/g, "");
  if (IAP_GATEWAY_ALIASES.has(lower) || IAP_GATEWAY_ALIASES.has(compact)) {
    return GATEWAY_IN_APP_PURCHASE;
  }
  return s;
}

function productIdsMatchCaseInsensitive(dbId, clientId) {
  const a = String(dbId || "").trim();
  const b = String(clientId || "").trim();
  if (!a || !b) return true;
  return a.toLowerCase() === b.toLowerCase();
}

function pickParams(req) {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  return { ...req.query, ...body };
}

//get coinPlan
exports.getCoinPackage = async (req, res) => {
  try {
    const rawCoinPlans = await CoinPlan.find({ isActive: true }).sort({ coins: 1, price: 1 }).lean();

    // Determine user country from query, header, or authenticated user profile
    let userCountry = req.query.country || req.query.countryCode || req.headers["country"] || "";
    if (!userCountry && req.user && req.user.userId) {
      const u = await User.findById(req.user.userId).select("country countryFlagImage").lean();
      if (u && u.country) userCountry = u.country;
    }

    const resolvedCurrency = await resolveCurrencyForCountry(userCountry);

    const coinPlan = rawCoinPlans.map((plan) => {
      const basePrice = Number(plan.price || 0);
      const baseActualPrice =
        plan.actualPrice !== undefined && Number(plan.actualPrice) > 0 ? Number(plan.actualPrice) : basePrice;

      // Check if custom price is configured for this country/currency
      let price = basePrice;
      let actualPrice = baseActualPrice;

      const customPrice = plan.countryPrices?.find(
        (cp) =>
          (cp.countryCode && cp.countryCode.toLowerCase() === (resolvedCurrency.countryCode || "").toLowerCase()) ||
          (cp.currencyCode && cp.currencyCode.toLowerCase() === (resolvedCurrency.currencyCode || "").toLowerCase())
      );

      if (customPrice && Number(customPrice.price) > 0) {
        price = Number(customPrice.price);
        actualPrice = customPrice.actualPrice ? Number(customPrice.actualPrice) : price;
      } else {
        price = calculateLocalizedPrice(basePrice, resolvedCurrency.exchangeRate);
        actualPrice = calculateLocalizedPrice(baseActualPrice, resolvedCurrency.exchangeRate);
      }

      let discount = plan.discount !== undefined ? Number(plan.discount) : 0;
      if (discount === 0 && actualPrice > price && actualPrice > 0) {
        discount = Math.round(((actualPrice - price) / actualPrice) * 100);
      }

      const displayPrice = `${resolvedCurrency.symbol} ${price}`;

      return {
        ...plan,
        basePrice,
        price,
        actualPrice,
        discount,
        currencySymbol: resolvedCurrency.symbol,
        currencyCode: resolvedCurrency.currencyCode,
        displayPrice,
      };
    });

    return res.status(200).json({
      status: true,
      message: "Retrive CoinPlan Successfully",
      currency: resolvedCurrency,
      userCountry: userCountry || resolvedCurrency.countryCode,
      data: coinPlan,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ status: false, error: error.message || "Internal Server error" });
  }
};

//purchase coinPlan ( coinPlan history )
exports.recordCoinPlanPurchase = async (req, res) => {
  try {
    if (!req.user || !req.user.userId) {
      return res.status(401).json({ status: false, message: "Unauthorized access. Invalid token." });
    }

    const params = pickParams(req);
    const { coinPlanId, paymentGateway, paymentId, productId, storeProductId } = params;

    if (!coinPlanId || !paymentGateway) {
      return res.json({ status: false, message: "Oops! Invalid details." });
    }

    const userObjectId = new mongoose.Types.ObjectId(req.user.userId);
    const coinPlanObjectId = new mongoose.Types.ObjectId(coinPlanId);
    const canonicalGateway = normalizePaymentGateway(paymentGateway);

    const storePid = String(storeProductId || productId || "").trim();

    const [user, coinPlan] = await Promise.all([
      User.findById(userObjectId).select("_id isVip coin").lean(),
      CoinPlan.findById(coinPlanObjectId).select("_id coins bonusCoins price productId").lean(),
    ]);

    if (!user) {
      return res.status(200).json({ status: false, message: "user does not found." });
    }

    if (!coinPlan) {
      return res.status(200).json({ status: false, message: "CoinPlan does not found." });
    }

    const planProductId = String(coinPlan.productId || "").trim();
    if (canonicalGateway === GATEWAY_IN_APP_PURCHASE && planProductId && storePid) {
      if (!productIdsMatchCaseInsensitive(planProductId, storePid)) {
        return res.status(200).json({
          status: false,
          message: "Product ID does not match this plan. Use the exact Product ID from admin (case must match App Store Connect).",
          expectedProductId: planProductId,
        });
      }
    }

    const trimmedPaymentId = paymentId && String(paymentId).trim() ? String(paymentId).trim() : "";
    if (trimmedPaymentId) {
      const existing = await History.findOne({
        type: 7,
        userId: user._id,
        razorpayPaymentId: trimmedPaymentId,
      })
        .select("_id")
        .lean();
      if (existing) {
        const fresh = await User.findById(userObjectId).select("coin").lean();
        return res.status(200).json({
          status: true,
          message: "Purchase already recorded.",
          totalCoins: fresh?.coin ?? user.coin ?? 0,
          duplicate: true,
        });
      }
    }

    const totalCoins = user.isVip ? coinPlan.coins + coinPlan.bonusCoins : coinPlan.coins;
    const uniqueId = await generateHistoryUniqueId();

    const historyData = {
      uniqueId: uniqueId,
      type: 7,
      userId: user._id,
      userCoin: totalCoins,
      bonusCoins: user.isVip ? coinPlan.bonusCoins : 0,
      price: coinPlan?.price,
      paymentGateway: canonicalGateway,
      date: new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }),
    };
    if (trimmedPaymentId) {
      historyData.razorpayPaymentId = trimmedPaymentId;
    }

    await Promise.all([
      User.updateOne({ _id: userObjectId }, { $inc: { coin: totalCoins, rechargedCoins: totalCoins } }),
      History.create(historyData),
    ]);

    const after = await User.findById(userObjectId).select("coin").lean();

    return res.status(200).json({
      status: true,
      message: "Coin plan purchased successfully.",
      totalCoins: after?.coin ?? user.coin + totalCoins,
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({ status: false, error: error.message || "Internal Server Error" });
  }
};

// Create Cashfree Order Session
exports.createCashfreeOrderSession = async (req, res) => {
  try {
    const params = pickParams(req);
    const { coinPlanId } = params;

    if (!coinPlanId) {
      return res.status(200).json({ status: false, message: "coinPlanId is required" });
    }

    const VipPlan = require("../../models/vipPlan.model");
    const [user, coinPlan, vipPlan, setting] = await Promise.all([
      User.findById(req.user.userId).lean(),
      CoinPlan.findById(coinPlanId).lean(),
      VipPlan.findById(coinPlanId).lean(),
      Setting.findOne({}).lean(),
    ]);

    const selectedPlan = coinPlan || vipPlan;
    if (!user || !selectedPlan || !setting) {
      return res.status(200).json({ status: false, message: "Required data not found" });
    }

    const isProduction = (setting.cashfreeSelectedEnv || "sandbox") === "production";
    let clientId = String(
      isProduction
        ? (setting.cashfreeProdClientId || setting.cashfreeClientId || "")
        : (setting.cashfreeTestClientId || setting.cashfreeClientId || "")
    ).trim();
    let clientSecret = String(
      isProduction
        ? (setting.cashfreeProdClientSecret || setting.cashfreeClientSecret || "")
        : (setting.cashfreeTestClientSecret || setting.cashfreeClientSecret || "")
    ).trim();
    if (clientId.toLowerCase().startsWith("cfsk_") && !clientSecret.toLowerCase().startsWith("cfsk_")) {
      const tmp = clientId;
      clientId = clientSecret;
      clientSecret = tmp;
    }
    const apiBase = isProduction ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg";

    const rawPhone = String(user.phone || user.mobileNumber || "").replace(/\D/g, "");
    const customerPhone = rawPhone.length >= 10 ? rawPhone.slice(-10) : "9876543210";
    const rawEmail = String(user.email || "").trim();
    const customerEmail = rawEmail && rawEmail.includes("@") ? rawEmail : "customer@quietchat.in";

    const orderId = `order_${new Date().getTime()}_${user._id.toString().slice(-4)}`;

    const response = await axios.post(
      `${apiBase}/orders`,
      {
        order_amount: selectedPlan.price,
        order_currency: "INR",
        order_id: orderId,
        customer_details: {
          customer_id: user._id.toString(),
          customer_name: user.name || "Customer",
          customer_email: customerEmail,
          customer_phone: customerPhone,
        },
        order_meta: {
          notify_url: "https://admin.quietchat.in/api/client/coinPlan/cashfreeWebhook",
        },
      },
      {
        headers: {
          "x-client-id": clientId,
          "x-client-secret": clientSecret,
          "x-api-version": "2023-08-01",
          "x-idempotency-key": orderId,
          "Content-Type": "application/json",
        },
      }
    );

    return res.status(200).json({
      status: true,
      message: "Order session created successfully",
      data: {
        ...response.data,
        isSandbox: !isProduction,
      },
    });
  } catch (error) {
    console.error("Cashfree Error:", error.response?.data || error.message);
    return res.status(200).json({
      status: false,
      message: error.response?.data?.message || error.message || "Failed to create order session",
    });
  }
};

// Verify Cashfree Payment and Add Coins
exports.verifyCashfreePayment = async (req, res) => {
  try {
    const { orderId, coinPlanId } = req.body;

    if (!orderId || !coinPlanId) {
      return res.status(200).json({ status: false, message: "orderId and coinPlanId are required" });
    }

    const [user, coinPlan, setting] = await Promise.all([
      User.findById(req.user.userId),
      CoinPlan.findById(coinPlanId).lean(),
      Setting.findOne({}).lean(),
    ]);

    if (!user || !coinPlan || !setting) {
      return res.status(200).json({ status: false, message: "Required data not found" });
    }

    const isProduction = setting.cashfreeSelectedEnv === "production";
    const clientId = isProduction ? setting.cashfreeProdClientId : setting.cashfreeTestClientId;
    const clientSecret = isProduction ? setting.cashfreeProdClientSecret : setting.cashfreeTestClientSecret;
    const apiBase = isProduction ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg";

    // Call Cashfree to check order status
    const response = await axios.get(`${apiBase}/orders/${orderId}`, {
      headers: {
        "x-client-id": clientId,
        "x-client-secret": clientSecret,
        "x-api-version": "2023-08-01",
      },
    });

    const orderData = response.data;

    if (orderData.order_status === "PAID") {
      // Check if this purchase was already processed
      const existingHistory = await History.findOne({
        type: 7,
        userId: user._id,
        razorpayPaymentId: orderId, // We use razorpayPaymentId field to store any external order ID
      }).lean();

      if (existingHistory) {
        return res.status(200).json({
          status: true,
          message: "Coins already credited for this order",
          totalCoins: user.coin,
        });
      }

      const coinsToCredit = user.isVip ? coinPlan.coins + coinPlan.bonusCoins : coinPlan.coins;
      const uniqueId = await generateHistoryUniqueId();

      const historyData = {
        uniqueId: uniqueId,
        type: 7,
        userId: user._id,
        userCoin: coinsToCredit,
        bonusCoins: user.isVip ? coinPlan.bonusCoins : 0,
        price: coinPlan.price,
        paymentGateway: "Cashfree",
        date: new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }),
        razorpayPaymentId: orderId, // Storing CF order ID here for uniqueness check
      };

      user.coin += coinsToCredit;
      user.rechargedCoins += coinsToCredit;

      await Promise.all([user.save(), History.create(historyData)]);

      return res.status(200).json({
        status: true,
        message: "Payment verified and coins credited successfully",
        totalCoins: user.coin,
      });
    } else {
      return res.status(200).json({
        status: false,
        message: `Payment not completed. Status: ${orderData.order_status}`,
      });
    }
  } catch (error) {
    console.error("Verification Error:", error.response?.data || error.message);
    return res.status(200).json({
      status: false,
      message: error.response?.data?.message || error.message || "Failed to verify payment",
    });
  }
};

