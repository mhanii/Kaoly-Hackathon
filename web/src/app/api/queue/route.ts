import { getQueue } from "@/lib/engine";
import { guard,ok } from "../_util";
const check=guard(60);
export function GET(){
  return check() ?? ok({groups:getQueue()});
}
