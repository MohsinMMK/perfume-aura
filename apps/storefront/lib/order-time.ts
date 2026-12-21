// Order times are shown in India Standard Time, whatever the server's zone.
export function formatOrderDate(at: Date): string {
  return at.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
}

export function formatOrderTime(at: Date): string {
  return at.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}
