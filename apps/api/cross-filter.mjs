import { problem } from "./access.mjs";
import { namePattern } from "./sql-references.mjs";
import { typedValue } from "./sql-parameters.mjs";

export const crossFilterKeySchema = {
  type: "string", nullable: true, pattern: `^(category|start|end|(text|number|date|boolean):${namePattern})$`,
};

export const crossChart = type => type === "bar" || type === "line";

export function applyCrossFilter(filters, key, value, dependentKeys = []) {
  const builtIn = !key.includes(":");
  const [type, name] = builtIn ? [key === "category" ? "text" : "date", key] : key.split(":");
  if (key === "category" && value.length > 500) throw problem(400, "The category value exceeds 500 characters.");
  typedValue({ name, type }, value, "filter value");
  const parameterFilters = { ...filters.parameterFilters };
  const oldValue = builtIn ? filters[key] : parameterFilters[key];
  if (oldValue !== value) {
    for (const childKey of dependentKeys) delete parameterFilters[childKey];
  }
  if (!builtIn) parameterFilters[key] = value;
  return { ...filters, ...(builtIn ? { [key]: value } : {}), parameterFilters };
}
