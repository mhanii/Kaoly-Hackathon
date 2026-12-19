export type Settings = {
  approvalLimit: number;
  lyonDisputes: "Lyon" | "Paris";
  reminderDays: number;
  renewalDays: number;
};

export const defaults: Settings = {
  approvalLimit: 3000, lyonDisputes: "Lyon", reminderDays: 1, renewalDays: 60,
};

export function invoiceOwner(settings: Settings, amount: number, lyonDispute: boolean, local: string) {
  if (amount > settings.approvalLimit) return { role: "Finance", name: "CFO" };
  const branch = lyonDispute ? settings.lyonDisputes : local;
  return { role: "Accounting", name: branch + " accounting" };
}
