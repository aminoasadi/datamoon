import ExcelJS from "exceljs/dist/exceljs.min.js";
import { checkWorkbookSize } from "../../../packages/worksheet-csv.mjs";

export { worksheetCsv } from "../../../packages/worksheet-csv.mjs";

export async function openWorkbook(file) {
  const buffer = await file.arrayBuffer();
  checkWorkbookSize(buffer);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  if (!workbook.worksheets.length) throw Error("No worksheets found.");
  return workbook;
}
