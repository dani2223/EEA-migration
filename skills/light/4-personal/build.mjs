// Личный скилл одним файлом: node build.mjs answers.json > SKILL.md
// Без базы и нейросети. render() не читает диск, поэтому работает и на сайте.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Карточки, которые нужны для страны и цели. Нет страны в списке — кейс не покрыт */
export const CARDS = {
  Германия: { туризм: ["schengen"], "Голубая карта": ["de"] },
  Испания: { туризм: ["schengen"], стартап: ["es"] },
};

export function render(answers, template, card) {
  const need = ["Гражданство", "Живёт", "Куда", "Цель"].filter((k) => !answers[k]);
  if (need.length) throw new Error(`не хватает ответов: ${need.join(", ")}`);
  const cards = CARDS[answers["Куда"]]?.[answers["Цель"]];
  if (!cards) throw new Error(`нет источников: ${answers["Куда"]}, ${answers["Цель"]}`);
  const line = (v) => String(v).replace(/["\s]+/g, " ").trim(); // ответ не должен ломать разметку
  const parts = {
    summary: line(`${answers["Гражданство"]} → ${answers["Куда"]}, ${answers["Цель"]}`),
    facts: Object.entries(answers).map(([k, v]) => `- ${line(k)}: ${line(v)}`).join("\n"),
    sources: cards.map((c) => card(c).trim().replace(/^# /gm, "### ")).join("\n\n"),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => parts[k]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  try {
    const answers = JSON.parse(readFileSync(process.argv[2], "utf8"));
    process.stdout.write(render(answers, read("template.md"), (c) => read(`../2-country-cards/countries/${c}.md`)));
  } catch (err) {
    console.error(`Скилл не собран: ${err.message}`);
    process.exit(1);
  }
}
