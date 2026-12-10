"use client";
import React from "react";
import { Table, TableHeader, TableColumn, TableBody, TableRow, TableCell } from "@/components/base/table/table";

export function ChartTable({ name, result, renderCell }) {
  return <Table aria-label={name} containerClassName="max-h-80 overflow-auto">
    <TableHeader>
      {result.columns.map((column, index) => <TableColumn key={column} id={column} isRowHeader={index === 0}>{column}</TableColumn>)}
    </TableHeader>
    <TableBody renderEmptyState={() => "No rows match the query."}>
      {result.rows.map((row, index) => <TableRow key={index} id={index}>
        {result.columns.map(column => <TableCell key={column}>{renderCell?.(row, column) ?? formatCell(row[column])}</TableCell>)}
      </TableRow>)}
    </TableBody>
  </Table>;
}

function formatCell(value) {
  if (value == null) return "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
