import { handleSsoAuthorizeRequest } from '../_sso.js';

export default async function handler(req: any, res: any) {
  return handleSsoAuthorizeRequest(req, res);
}
