import { copyFileSync, readFileSync, writeFileSync } from "node:fs";

const path = "playground/ict/menu.ts";
const backup = "playground/ict/menu.ts.before-ict2";
let source = readFileSync(path, "utf8");

if (source.includes('from "./ict-2/overlay"') || source.includes("from './ict-2/overlay'")) {
  console.log("ICT 2 is already registered in playground/ict/menu.ts; no changes made.");
  process.exit(0);
}

const ict1Import = /import (\{ registerIct1, ICT_1_TYPE \}) from ["']\.\/ict-1\/(?:overlay|base)["'];/;
if (!ict1Import.test(source)) {
  throw new Error(
    "ICT 1 menu registration was not found. No files were changed. Inspect playground/ict/menu.ts before continuing.",
  );
}

const changes = [];
const add = (pattern, replacement, name) => {
  const next = source.replace(pattern, replacement);
  if (next === source) throw new Error(`Could not apply ${name}. No files were changed.`);
  source = next;
  changes.push(name);
};

add(
  ict1Import,
  (match) => `${match}\nimport { registerIct2, ICT_2_TYPE } from "./ict-2/overlay";`,
  "ICT 2 import",
);
add(
  /  ict1Active: boolean,\n/,
  "  ict1Active: boolean,\n  ict2Active: boolean,\n",
  "ICT 2 menu state",
);
add(
  /    \{ id: "ict-2", label: textOf\(i18n, msg\("playground\.ictMenu\.ict2", "ICT 2"\)\), disabled: true, title: unavailable \},/,
  `    {\n      id: ICT_2_TYPE,\n      label: textOf(i18n, msg("playground.ictMenu.ict2", "ICT 2 — Opening Range Trial")),\n      toggle: true,\n      checked: ict2Active,\n    },`,
  "ICT 2 dropdown row",
);
add(
  /  const unregisterIct1 = registerIct1\(\);\n/,
  "  const unregisterIct1 = registerIct1();\n  const unregisterIct2 = registerIct2();\n",
  "ICT 2 registration",
);
add(
  /      const isIct1Active = \(\): boolean =>\n        ctx\.chart\.presentNativeIndicators\(\)\.includes\(ICT_1_TYPE\);\n/,
  (match) => `${match}      const isIct2Active = (): boolean =>\n        ctx.chart.presentNativeIndicators().includes(ICT_2_TYPE);\n`,
  "ICT 2 active state",
);
add(
  /ictMenuItems\(ctx\.i18n, isIctBaseActive\(\), isIct1Active\(\)\)/g,
  "ictMenuItems(ctx.i18n, isIctBaseActive(), isIct1Active(), isIct2Active())",
  "ICT 2 menu refresh",
);
add(
  /      const toggleIct1 = \(\): void => \{/,
  `      const toggleIct2 = (): void => {\n        if (isIct2Active()) {\n          ctx.chart\n            .indicators()\n            .find((indicator) => indicator.nativeType === ICT_2_TYPE)\n            ?.remove();\n        } else {\n          ctx.addNativeIndicator(ICT_2_TYPE);\n        }\n        menu?.setItems(ictMenuItems(ctx.i18n, isIctBaseActive(), isIct1Active(), isIct2Active()));\n      };\n\n      const toggleIct1 = (): void => {`,
  "ICT 2 toggle",
);
add(
  /            if \(id === ICT_1_TYPE\) toggleIct1\(\);/,
  (match) => `${match}\n            if (id === ICT_2_TYPE) toggleIct2();`,
  "ICT 2 selection",
);
add(
  /    unregisterIct1\(\);\n/,
  "    unregisterIct1();\n    unregisterIct2();\n",
  "ICT 2 cleanup",
);

copyFileSync(path, backup);
writeFileSync(path, source);
console.log(`Updated ${path} with ${changes.length} guarded ICT 2 changes.`);
console.log(`Backup created at ${backup}.`);
