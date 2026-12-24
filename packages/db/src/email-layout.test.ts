import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderEmail } from "./email-layout";

describe("shared email layout", () => {
  it("escapes every value a caller passes", () => {
    const bad = `<img src=x onerror="1">&'`;
    const { html } = renderEmail({
      audience: "customer",
      preview: bad,
      heading: bad,
      paragraphs: [bad],
      code: bad,
      facts: [{ label: bad, value: bad }],
      lines: [bad],
      actions: [{ label: bad, url: `https://perfumeaura.com/?q="${bad}` }, { label: bad, url: "https://perfumeaura.com" }],
      notes: [bad],
    });
    assert.doesNotMatch(html, /<img src=x/);
    assert.equal(html.match(/<img /g)?.length, 1);
    assert.match(html, /&lt;img src=x onerror=&quot;1&quot;&gt;&amp;&#39;/);
  });

  it("keeps a plain text version with every fact, link and note", () => {
    const { text } = renderEmail({
      audience: "customer",
      preview: "Preview",
      heading: "Heading",
      paragraphs: ["Paragraph"],
      facts: [{ label: "Order", value: "PA-1" }],
      lines: ["1 × Oud, 50 ml", " ", "Total ₹779"],
      actions: [{ label: "View order", url: "https://perfumeaura.com/a?b=1&c=2" }],
      notes: ["Note"],
    });
    assert.equal(text, [
      "Heading",
      "Paragraph",
      "Order: PA-1",
      "1 × Oud, 50 ml\nTotal ₹779",
      "View order: https://perfumeaura.com/a?b=1&c=2",
      "Note",
      "--\nNeed help? Reply to this email or write to support@perfumeaura.com.\nPerfume Aura, Masjid Banda Road, Kondapur, Hyderabad 500084",
    ].join("\n\n"));
  });

  it("does not tell the team to contact support", () => {
    const { text } = renderEmail({ audience: "team", preview: "P", heading: "H", paragraphs: [] });
    assert.doesNotMatch(text, /support@/);
  });
});
