import { initial,type Brain } from "./brain";
import { openPolicy,sealPolicy } from "./sign";

export const cookieName="lefil-policy";
export function currentBrain(request:Pick<Request,"headers">):Brain {
  const token=request.headers.get("cookie")?.split(/;\s*/).find(s=>s.startsWith(cookieName+"="))?.slice(cookieName.length+1);
  if (!token) return initial;
  const value=openPolicy(token) as {state?:Brain}|null;
  return value?.state ?? initial;
}
export function brainCookie(state:Brain) {
  return sealPolicy({state});
}
