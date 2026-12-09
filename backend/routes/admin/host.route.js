//express
const express = require("express");
const route = express.Router();

//checkAccessWithSecretKey
const checkAccessWithSecretKey = require("../../checkAccess");

//multer
const multer = require("multer");
const storage = require("../../util/multer");
const upload = multer({ storage });

//controller
const HostController = require("../../controllers/admin/host.controller");

//retrive host requests
route.get("/fetchHostRequest", checkAccessWithSecretKey(), HostController.fetchHostRequest);

//accept Or decline host request
route.patch("/handleHostRequest", checkAccessWithSecretKey(), HostController.handleHostRequest);

//assign host under agency
route.patch("/assignHostToAgency", checkAccessWithSecretKey(), HostController.assignHostToAgency);

//get agency's hosts
route.get("/listAgencyHosts", checkAccessWithSecretKey(), HostController.listAgencyHosts);

//create host
route.post(
  "/createHost",
  checkAccessWithSecretKey(),
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "photoGallery", maxCount: 20 },
    { name: "video", maxCount: 20 },
    { name: "liveVideo", maxCount: 20 },
    { name: "profileVideo", maxCount: 20 },
  ]),
  HostController.createHost
);

//update host
route.patch(
  "/updateHost",
  checkAccessWithSecretKey(),
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "photoGallery", maxCount: 20 },
    { name: "video", maxCount: 20 },
    { name: "liveVideo", maxCount: 20 },
    { name: "profileVideo", maxCount: 20 },
  ]),
  HostController.updateHost
);

//toggle host status
route.patch("/toggleHostStatusByType", checkAccessWithSecretKey(), HostController.toggleHostStatusByType);

//save expert media
route.post("/saveExpertMedia", checkAccessWithSecretKey(), HostController.saveExpertMedia);

//update expert chat rate
route.post("/updateExpertChatRate", checkAccessWithSecretKey(), HostController.updateExpertChatRate);

//update expert metrics (rating & helpedCount)
route.post("/updateExpertMetrics", checkAccessWithSecretKey(), HostController.updateExpertMetrics);

//get ai experts with media
route.get("/getAiExpertsWithMedia", checkAccessWithSecretKey(), HostController.getAiExpertsWithMedia);

//get ai hosts with media
route.get("/getAiHostsWithMedia", checkAccessWithSecretKey(), HostController.getAiHostsWithMedia);

//save host media
route.post("/saveHostMedia", checkAccessWithSecretKey(), HostController.saveHostMedia);

//toggle AI Model active/inactive status (syncs Python AI + MongoDB)
route.post("/toggleAiModelStatus", checkAccessWithSecretKey(), HostController.toggleAiModelStatus);

//admin force-end host live stream
route.post("/terminateHostLive", checkAccessWithSecretKey(), HostController.terminateHostLive);

//get host's profile
route.get("/fetchHostProfile", checkAccessWithSecretKey(), HostController.fetchHostProfile);

//get hosts
route.get("/fetchHostList", checkAccessWithSecretKey(), HostController.fetchHostList);

//delete host
route.delete("/deleteHost", checkAccessWithSecretKey(), HostController.deleteHost);

module.exports = route;
