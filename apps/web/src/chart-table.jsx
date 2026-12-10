"use client";
import React from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Table, TableHeader, TableColumn, TableBody, TableRow, TableCell } from "@/components/base/table/table";

export function ChartTable({ name, result, renderCell, translateColumns = false }) {
  const { t } = useWorkspaceLanguage();
  return <Table aria-label={name} size="sm" containerClassName="max-h-80 overflow-auto">
    <TableHeader>
      {result.columns.map((column, index) => (
        <TableColumn key={index} id={`column-${index}`} isRowHeader={index === 0}>{translateColumns ? t(column) : column}</TableColumn>
      ))}
    </TableHeader>
    <TableBody renderEmptyState={() => t("No rows match the query.")}>
      {result.rows.map((row, rowIndex) => <TableRow key={rowIndex} id={`row-${rowIndex}`}>
        {result.columns.map((column, columnIndex) => (
          <TableCell key={columnIndex} id={`row-${rowIndex}-column-${columnIndex}`}>
            {renderCell?.(row, column) ?? <bdi>{formatCell(row[column])}</bdi>}
          </TableCell>
        ))}
      </TableRow>)}
    </TableBody>
  </Table>;
}

function formatCell(value) {
  if (value == null) return "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
