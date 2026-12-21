/** Order times are shown in India Standard Time, whatever the server's zone. */
export function formatOrderTime(at: Date): string {
  return at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
}
