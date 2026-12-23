import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const opsRoot = resolve(currentDirectory, "..");

async function tsxFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) return tsxFiles(path);
      return entry.isFile() && entry.name.endsWith(".tsx") ? [path] : [];
    }),
  );
  return nested.flat();
}

describe("Phase 05 UI and query contracts", () => {
  it("uses composed Base UI feedback instead of native or legacy shortcuts", async () => {
    const files = [
      ...(await tsxFiles(resolve(opsRoot, "app"))),
      ...(await tsxFiles(resolve(opsRoot, "components"))),
    ];
    for (const file of files) {
      const source = await readFile(file, "utf8");
      assert.doesNotMatch(source, /\b(?:window\.)?(?:confirm|alert)\s*\(/);
      assert.doesNotMatch(source, /\basChild\b/);
      assert.doesNotMatch(source, /\bspace-y-/);
      assert.doesNotMatch(source, /\bnativeButton=\{false\}/);
      if (!file.endsWith("app-sidebar.tsx")) {
        assert.doesNotMatch(
          source,
          /render\s*=\s*\{\s*<Link\b/s,
          `${file} composes a Link through a non-link primitive`,
        );
      }
      assert.doesNotMatch(
        source,
        /<Spinner\b(?![^>]*\bdata-icon=)[^>]*>/s,
        `${file} has a pending spinner without data-icon`,
      );
    }
  });

  it("keeps focused pending Astryx Buttons in the tab order", async () => {
    const files = [
      ...(await tsxFiles(resolve(opsRoot, "app"))),
      ...(await tsxFiles(resolve(opsRoot, "components"))),
    ];
    for (const file of files) {
      const source = await readFile(file, "utf8");
      // isLoading keeps a pending Button focusable through aria-disabled;
      // isDisabled would drop keyboard focus mid-submit.
      assert.doesNotMatch(
        source,
        /<Button\b[^>]*\bisDisabled=\{pending\b[^>]*>/s,
        `${file} disables a pending Astryx Button instead of using isLoading`,
      );
    }
  });

  it("keeps every growing list bounded and deterministically ordered", async () => {
    const files = await Promise.all(
      ["products.ts", "customer-reads.ts", "invoice-reads.ts", "payments.ts", "bottles.ts", "oil-reads.ts", "supplies.ts"].map(
        async (name) => ({
          name,
          source: await readFile(resolve(currentDirectory, name), "utf8"),
        }),
      ),
    );
    for (const file of files) {
      assert.match(file.source, /\.limit\(pageSize\)/, file.name);
      assert.match(file.source, /\.offset\(pageOffset\(page, pageSize\)\)/, file.name);
      assert.match(file.source, /desc\([^)]*\.id\)/, file.name);
    }
  });

  it("uses the purpose-specific low-stock layout query and cached session", async () => {
    const [layout, session] = await Promise.all([
      readFile(resolve(opsRoot, "app/(dashboard)/layout.tsx"), "utf8"),
      readFile(resolve(currentDirectory, "session.ts"), "utf8"),
    ]);
    assert.match(layout, /getLowStockCount/);
    assert.doesNotMatch(layout, /getDashboardStats/);
    assert.match(session, /export const getSession = cache\(/);
  });

  it("keeps dashboard-only providers out of the auth client graph", async () => {
    const authFiles = await tsxFiles(resolve(opsRoot, "app/(auth)"));
    const [rootLayout, dashboardLayout, appShell, ...authSources] =
      await Promise.all([
        readFile(resolve(opsRoot, "app/layout.tsx"), "utf8"),
        readFile(resolve(opsRoot, "app/(dashboard)/layout.tsx"), "utf8"),
        readFile(resolve(opsRoot, "components/app-shell.tsx"), "utf8"),
        ...authFiles.map((file) => readFile(file, "utf8")),
      ]);
    assert.doesNotMatch(rootLayout, /TooltipProvider|Toaster/);
    for (const source of authSources) {
      assert.doesNotMatch(source, /TooltipProvider|Toaster/);
    }
    assert.match(dashboardLayout, /<AppShell\b/);
    // Astryx toasts mount their own viewport, so the shell needs no providers.
    assert.match(appShell, /<AstryxAppShell\b/);
    assert.doesNotMatch(appShell, /TooltipProvider|Toaster/);
  });

  it("makes ops motion immediate when reduced motion is requested", async () => {
    const globalStyles = await readFile(
      resolve(opsRoot, "app/globals.css"),
      "utf8",
    );
    const mediaStart = globalStyles.indexOf(
      "@media (prefers-reduced-motion: reduce)",
    );
    assert.notEqual(mediaStart, -1);
    const reducedMotionStyles = globalStyles.slice(mediaStart);
    assert.match(reducedMotionStyles, /\*,\s*::before,\s*::after\s*\{/);
    assert.match(
      reducedMotionStyles,
      /animation-duration: 0\.01ms !important/,
    );
    assert.match(reducedMotionStyles, /animation-iteration-count: 1 !important/);
    assert.match(
      reducedMotionStyles,
      /transition-duration: 0\.01ms !important/,
    );
    assert.match(reducedMotionStyles, /transition-delay: 0ms !important/);
    assert.match(reducedMotionStyles, /scroll-behavior: auto !important/);
  });

  it("paginates invoice-scoped payment history without silently truncating it", async () => {
    const invoiceDetail = await readFile(
      resolve(opsRoot, "app/(dashboard)/invoices/[id]/page.tsx"),
      "utf8",
    );
    assert.match(invoiceDetail, /parsePage\(resolvedSearch\.paymentsPage\)/);
    assert.match(
      invoiceDetail,
      /listPayments\(\{\s*invoiceId:\s*id,\s*page:\s*paymentsPage\s*\}\)/s,
    );
    assert.match(invoiceDetail, /pageParam="paymentsPage"/);
    assert.match(invoiceDetail, /canonicalPage\(/);
    assert.doesNotMatch(
      invoiceDetail,
      /listPayments\(\{\s*invoiceId:\s*id,\s*pageSize:/s,
    );
  });

  it("keeps simultaneously mounted stock labels and controls uniquely associated", async () => {
    const [
      fieldSource,
      receiveSource,
      adjustSource,
      receiveSupplySource,
      adjustSupplySource,
    ] = await Promise.all([
      readFile(resolve(opsRoot, "components/form-field.tsx"), "utf8"),
      readFile(
        resolve(opsRoot, "components/stock/receive-stock-form.tsx"),
        "utf8",
      ),
      readFile(
        resolve(opsRoot, "components/stock/adjust-stock-form.tsx"),
        "utf8",
      ),
      readFile(
        resolve(opsRoot, "components/supplies/receive-supply-form.tsx"),
        "utf8",
      ),
      readFile(
        resolve(opsRoot, "components/supplies/adjust-supply-form.tsx"),
        "utf8",
      ),
    ]);
    assert.match(fieldSource, /id\?: string/);
    assert.match(fieldSource, /const fieldId = id \?\? name/g);
    // Product detail mounts one receive/adjust pair per variant.
    for (const source of [receiveSource, adjustSource]) {
      assert.match(source, /const fieldId = useId\(\)/);
      assert.match(source, /name="note"\s+id=\{`\$\{fieldId\}-note`\}/s);
    }
    assert.match(receiveSupplySource, /name="note"\s+id="receive-supply-note"/s);
    assert.match(adjustSupplySource, /name="note"\s+id="adjust-supply-note"/s);
  });

  it("keeps sale capture controls touch-sized and retains payment notes", async () => {
    const [fieldSource, saleWizardSource, returnFormSource] = await Promise.all([
      readFile(resolve(opsRoot, "components/form-field.tsx"), "utf8"),
      readFile(resolve(opsRoot, "components/sales/sale-wizard.tsx"), "utf8"),
      readFile(
        resolve(opsRoot, "components/invoices/receive-return-form.tsx"),
        "utf8",
      ),
    ]);
    assert.match(fieldSource, /inputClassName\?: string/);
    assert.match(fieldSource, /controlClassName=\{cn\(inputClassName\)\}/);

    const fields = saleWizardSource.match(/<FormField\b[\s\S]*?\/>/g) ?? [];
    const fieldsByName = new Map(
      fields.flatMap((field) => {
        const name = field.match(/name="([^"]+)"/)?.[1];
        return name ? [[name, field] as const] : [];
      }),
    );
    for (const name of [
      "name",
      "email",
      "phone",
      "city",
      "addressLine",
      "paymentReference",
    ]) {
      assert.match(
        fieldsByName.get(name) ?? "",
        /inputClassName="min-h-11"/,
        `${name} needs a 44 px touch target`,
      );
    }
    assert.match(saleWizardSource, /const \[paymentNote, setPaymentNote\] = useState\(""\)/);
    assert.match(saleWizardSource, /paymentReference,\s*paymentNote,\s*paymentIdempotencyKey:/s);
    assert.match(saleWizardSource, /label="Payment note"\s+name="paymentNote"/s);
    assert.match(returnFormSource, /const formElement = event\.currentTarget/);
    assert.match(returnFormSource, /formElement\.reset\(\)/);
  });
});
