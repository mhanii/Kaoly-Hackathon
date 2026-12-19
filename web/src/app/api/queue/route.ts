import { currentBrain } from "@/lib/policy";
import { getQueue } from "@/lib/engine";
import { guard,ok } from "../_util";
const check=guard(60);
export function GET(req:Request){
  return check() ?? ok({groups:getQueue(currentBrain(req).settings)});
}
