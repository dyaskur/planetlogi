import { handleAdminApiProxy, type AdminPagesContext } from "../_lib/proxy";

export function onRequest(context: AdminPagesContext): Promise<Response> {
  return handleAdminApiProxy(context.request, context.env);
}
