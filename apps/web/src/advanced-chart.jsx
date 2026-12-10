import React, { memo, useEffect, useRef, useState } from "react";
import { init, registerMap, getMap, graphic, use } from "echarts/core";
import {
  BarChart, BoxplotChart, CustomChart, FunnelChart, GaugeChart, LineChart,
  PieChart, SankeyChart, ScatterChart, TreemapChart,
} from "echarts/charts";
import { GeoComponent, GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { feature } from "topojson-client";
import world from "world-atlas/countries-110m.json";
import { Button } from "@/components/base/buttons/button";
import { ChartTable } from "./chart-table";
import { prepareChart } from "./chart-data.mjs";

use([BarChart, BoxplotChart, CustomChart, FunnelChart, GaugeChart, LineChart, PieChart, SankeyChart,
  ScatterChart, TreemapChart, GeoComponent, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function Plot({ name, height, renderOptions }) {
  const host = useRef(null);
  useEffect(() => {
    const element = host.current;
    const plot = init(element, undefined, { renderer: "svg" });
    const theme = getComputedStyle(element);
    const token = key => theme.getPropertyValue(`--color-${key}`).trim();
    const text = token("text-secondary");
    const separator = token("separator-border");
    const primary = token("text-primary");
    const palette = [1, 2, 3, 4, 5].map(index => token(`chart-${index}`));
    const config = renderOptions({ text, separator, primary, palette, token });
    plot.setOption({
      animation: false, color: palette, textStyle: { color: text },
      ...config,
      tooltip: { ...config.tooltip, renderMode: "richText", backgroundColor: token("background-primary-default"),
        borderColor: separator, textStyle: { color: primary } },
    });
    const observer = new ResizeObserver(() => plot.resize());
    observer.observe(element);
    return () => { observer.disconnect(); plot.dispose(); };
  }, [renderOptions]);
  return <div ref={host} dir="ltr" role="img" aria-label={name} data-plot="" style={{ height }} />;
}

function numericAxis(axisColor) {
  return { type: "value", splitLine: { lineStyle: { color: axisColor, type: "dashed" } } };
}

function optionsFor(type, data, { x, y, secondary }, theme) {
  const { points, coordinates, boxes, steps, nodes, links } = data;
  const { palette, separator, primary, token } = theme;
  const edge = { left: 16, right: 24, bottom: 24, top: 16, outerBoundsMode: "same" };
  const names = points?.map(point => point.label);
  const values = points?.map(point => point.value);
  const categories = data => ({ type: "category", data, axisTick: { show: false } });
  const value = numericAxis(separator);

  switch (type) {
    case "area":
      return { grid: edge, tooltip: { trigger: "axis" }, xAxis: categories(names), yAxis: value,
        series: [{ name: y, type: "line", data: values, areaStyle: { opacity: .25 }, showSymbol: false }] };
    case "trend":
      return { grid: { left: 10, right: 10, top: 8, bottom: 10 }, xAxis: { ...categories(names), show: false },
        yAxis: { ...value, show: false, scale: true }, tooltip: { trigger: "axis" },
        series: [{ type: "line", data: values, showSymbol: false, areaStyle: { opacity: .13 } }] };
    case "row":
      return { grid: edge, tooltip: { trigger: "axis" }, yAxis: { ...categories(names), inverse: true },
        xAxis: value, series: [{ name: y, type: "bar", data: values, barMaxWidth: 40 }] };
    case "combo":
      return { grid: { ...edge, top: 42 }, legend: { textStyle: { color: theme.text } }, tooltip: { trigger: "axis" },
        xAxis: categories(names), yAxis: value,
        series: [{ name: y, type: "bar", data: values, barMaxWidth: 45 },
          { name: secondary, type: "line", data: points.map(point => point.secondary) }] };
    case "waterfall":
      return {
        grid: edge, xAxis: categories(steps.map(step => step.label)), yAxis: value, tooltip: {},
        series: [{
          type: "custom", encode: { x: 0, y: [1, 2], tooltip: [3] },
          dimensions: [x, "Start", "End", y],
          data: steps.map((step, index) => [index, step.start, step.end, step.delta]),
          renderItem(params, api) {
            const start = api.coord([api.value(0), api.value(1)]);
            const end = api.coord([api.value(0), api.value(2)]);
            const width = Math.min(42, api.size([1, 0])[0] * .6);
            const shape = graphic.clipRectByRect({ x: start[0] - width / 2, y: Math.min(start[1], end[1]),
              width, height: Math.max(1, Math.abs(start[1] - end[1])) }, params.coordSys);
            return shape ? { type: "rect", shape,
              style: { fill: api.value(3) >= 0 ? palette[0] : palette[2] } } : null;
          },
        }],
      };
    case "scatter":
      return { grid: edge, xAxis: { ...value, scale: true, name: x }, yAxis: { ...value, scale: true },
        dimensions: [x, y], series: [{ type: "scatter", data: coordinates, symbolSize: 9 }] };
    case "map":
      if (!getMap("world")) registerMap("world", feature(world, world.objects.countries));
      return {
        geo: { map: "world", roam: true, silent: false, label: { show: false },
          itemStyle: { areaColor: token("background-secondary-default"), borderColor: separator },
          emphasis: { label: { show: false } } },
        series: [{ type: "scatter", coordinateSystem: "geo", data: coordinates, symbolSize: 8 }],
      };
    case "box-plot":
      return { grid: edge, xAxis: categories(boxes.map(box => box.name)), yAxis: value,
        series: [{ type: "boxplot", data: boxes, itemStyle: { borderColor: palette[0], color: palette[1] } }] };
    case "pie":
    case "treemap":
    case "funnel":
      return { series: [{ type, data: points.map(point => ({ name: point.label, value: point.value })),
        ...(type === "pie" ? { radius: "63%", label: { color: primary } } :
          type === "treemap" ? { breadcrumb: { show: false }, roam: false, nodeClick: false } :
            { sort: "none", label: { position: "inside" }, gap: 3 }) }] };
    case "gauge":
      return { series: [{ type: "gauge", min: 0, max: data.target,
        progress: { show: true, clip: true, width: 10 },
        axisLine: { lineStyle: { width: 10, color: [[1, separator]] } },
        axisLabel: { color: theme.text }, axisTick: { show: false }, splitLine: { show: false },
        pointer: { width: 4, length: "56%" }, detail: { color: primary, formatter: number.format(data.value) },
        data: [{ value: Math.max(0, Math.min(data.target, data.value)) }] }] };
    case "sankey":
      return { series: [{ type: "sankey", data: nodes, links, left: 12, right: "20%", top: 18, bottom: 18,
        label: { color: primary }, lineStyle: { color: "gradient", opacity: .35 }, emphasis: { focus: "adjacency" } }] };
  }
}

function RecordDetail({ name, result }) {
  const [offset, setOffset] = useState(0);
  const index = Math.min(offset, result.rows.length - 1);
  if (index < 0) return <p className="text-body-regular text-text-secondary">No rows match the query.</p>;
  const record = result.rows[index];
  return <div className="flex flex-col gap-3">
    <div className="row-between">
      <span className="text-caption-1-regular text-text-secondary">Record {index + 1} of {result.rows.length}</span>
      <div className="flex gap-2">
        <Button size="small" variant="secondary" disabled={index === 0} onClick={() => setOffset(index - 1)}>Previous</Button>
        <Button size="small" variant="secondary" disabled={index + 1 === result.rows.length} onClick={() => setOffset(index + 1)}>Next</Button>
      </div>
    </div>
    <ChartTable name={name} result={{ columns: ["Field", "Value"],
      rows: result.columns.map(column => ({ Field: column, Value: record[column] })) }} />
  </div>;
}

function AdvancedChart({ type, name, result, x, y, options, height }) {
  if (type === "detail") return <RecordDetail name={name} result={result} />;
  const data = prepareChart(type, result, x, y, options);
  if (data.message) return <p className="text-body-regular text-text-secondary py-8">{data.message}</p>;
  if (type === "pivot") return <ChartTable name={name} result={data.table} />;
  if (type === "progress") {
    const completion = Math.max(0, Math.min(100, data.value / data.target * 100));
    return <div className="flex flex-col gap-3 py-8">
      <div className="row-between"><span className="text-title-2-medium">{number.format(data.value)}</span>
        <span className="text-caption-1-regular text-text-secondary">Target {number.format(data.target)}</span></div>
      <progress aria-label={name} className="chart-progress" max={100} value={completion} />
    </div>;
  }
  const plot = <Plot name={name} height={type === "trend" ? Math.max(90, height - 90) : height}
    renderOptions={theme => optionsFor(type, data, { x, y, secondary: options.secondary }, theme)} />;
  if (type !== "trend") return plot;
  const latest = data.points.at(-1);
  const previous = data.points.at(-2);
  const change = previous?.value ? (latest.value - previous.value) / Math.abs(previous.value) * 100 : null;
  return <div className="flex flex-col gap-2">
    <strong className="text-title-2-medium">{number.format(latest.value)}</strong>
    <p className="text-caption-1-regular text-text-secondary">{latest.label}
      {change !== null ? ` · ${change >= 0 ? "+" : ""}${number.format(change)}% vs. ${previous.label}` : ""}</p>
    {plot}
  </div>;
}

export default memo(AdvancedChart);
