import { Tooltip } from "@mui/material";
import Link from "next/link";
import { usePathname } from "next/navigation";

const Navigator = (props: any) => {
  const location = usePathname();

  const { name, path, navIcon, onClick, navSVG, navIconImg, key, path2 , path3 , path4 , path5, path6, path7, path8, subPaths } =
    props;

  const isActive =
    (path && location === path) ||
    (path2 && location === path2) ||
    (path3 && location === path3) ||
    (path4 && location === path4) ||
    (path5 && location === path5) ||
    (path6 && location === path6) ||
    (path7 && location === path7) ||
    (path8 && location === path8) ||
    (Array.isArray(subPaths) && subPaths.includes(location));

  return (
    <>
      <li onClick={onClick} key={key}>
        <Tooltip title={name} placement="right">
          <Link
            href={path ? { pathname: path } : "#"}
            scroll={false}
            onClick={(e) => {
              if (!path) e.preventDefault();
            }}
            className={`${isActive ? "activeMenu" : ""} betBox`}
          >
            <div>
              {navIconImg ? (
                <>
                  <img src={navIconImg} alt="" />
                </>
              ) : navIcon ? (
                <>
                  <i className={navIcon}></i>
                </>
              ) : (
                <>{navSVG}</>
              )}
              <span className="text-capitalize my-auto subtext">{name}</span>
            </div>
            {props?.children && <i className="ri-arrow-right-s-line fs-18"></i>}
          </Link>
        </Tooltip>
        {/* If Submenu */}
        {props.children != null && (
          <Tooltip title={name} placement="right">
            {props.children}
          </Tooltip>
        )}
      </li>
    </>
  );
};

export default Navigator;
