import "../../i18n/init";
import "../../styles/app.css";
import { configureWebSessionPolicy } from "../../store/authStore";
import { mountPortalApp } from "../shared/mountPortal";
import { router } from "./router";
import { TEACHER_SESSION_POLICY } from "./sessionPolicy";

configureWebSessionPolicy(TEACHER_SESSION_POLICY);
mountPortalApp(router);
