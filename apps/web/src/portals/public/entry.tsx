import "../../i18n/init";
import "../../styles/app.css";
import { configureWebSessionPolicy } from "../../store/authStore";
import { mountPortalApp } from "../shared/mountPortal";
import { router } from "./router";
import { PUBLIC_SESSION_POLICY } from "./sessionPolicy";

configureWebSessionPolicy(PUBLIC_SESSION_POLICY);
mountPortalApp(router);
