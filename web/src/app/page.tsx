import { getPlan } from "@/lib/engine";
import Plan from "@/components/desk/Plan";
export default function Page() {
  return <Plan jobs={getPlan().jobs} />;
}
