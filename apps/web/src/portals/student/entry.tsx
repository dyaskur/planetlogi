import "../../i18n/init";
import "../../styles/app.css";
import { warmTtsCapability } from "../../components/ttsAudio";
import { configureWebSessionPolicy } from "../../store/authStore";
import { mountPortalApp } from "../shared/mountPortal";
import { router } from "./router";
import { STUDENT_SESSION_POLICY } from "./sessionPolicy";

configureWebSessionPolicy(STUDENT_SESSION_POLICY);
void warmTtsCapability();
mountPortalApp(router);
