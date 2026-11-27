const SVG_NS = "http://www.w3.org/2000/svg";

export function escapeSvgText(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function buildPieSegments(slices, size = 220) {
  const usable = slices.filter(item => Number(item.amount) > 0);
  const center = size / 2;
  const radius = size * 0.39;
  if (usable.length === 1) {
    return [{
      ...usable[0],
      fullCircle: true,
      path: "",
      center,
      radius
    }];
  }
  let angle = -Math.PI / 2;
  const total = usable.reduce((sum, item) => sum + Number(item.amount), 0);
  return usable.map(item => {
    const sweep = total > 0 ? (Number(item.amount) / total) * Math.PI * 2 : 0;
    const start = angle;
    const end = angle + sweep;
    const x1 = center + radius * Math.cos(start);
    const y1 = center + radius * Math.sin(start);
    const x2 = center + radius * Math.cos(end);
    const y2 = center + radius * Math.sin(end);
    const largeArc = sweep > Math.PI ? 1 : 0;
    angle = end;
    return {
      ...item,
      fullCircle: false,
      path: `M ${center} ${center} L ${x1.toFixed(3)} ${y1.toFixed(3)} A ${radius} ${radius} 0 ${largeArc} 1 ${x2.toFixed(3)} ${y2.toFixed(3)} Z`,
      center,
      radius
    };
  });
}

export function buildLineGeometry(values, width = 320, height = 170) {
  if (!values.length) return [];
  const left = 20;
  const right = 12;
  const top = 14;
  const bottom = 28;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const max = Math.max(...values.map(item => Number(item.amount) || 0), 1);
  return values.map((item, index) => ({
    ...item,
    x: left + (values.length === 1 ? plotWidth / 2 : (index / (values.length - 1)) * plotWidth),
    y: top + plotHeight - ((Number(item.amount) || 0) / max) * plotHeight,
    baseline: top + plotHeight
  }));
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  return element;
}

function compactNumber(value) {
  if (value >= 1000) {
    const scaled = value / 1000;
    const digits = scaled >= 100 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
    return `${digits}k`;
  }
  return String(Math.round(value));
}

export function renderPieChart(svg, slices, options = {}) {
  const width = options.width || 320;
  const height = options.height || 230;
  const size = Math.min(width, height - 20);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren();
  const segments = buildPieSegments(slices, size);
  const offsetX = (width - size) / 2;
  const offsetY = 8;
  if (!segments.length) {
    const empty = svgElement("text", {
      x: width / 2,
      y: height / 2,
      "text-anchor": "middle",
      class: "chart-empty-label"
    });
    empty.textContent = options.emptyLabel || "No data";
    svg.append(empty);
    return;
  }
  segments.forEach((segment, index) => {
    const color = options.colors?.[index] || options.colors?.[segment.categoryId] || segment.color ||
      ["#1f6b57", "#e9874a", "#e4b750", "#6c8fca", "#b596d8", "#82a77a"][index % 6];
    const shape = segment.fullCircle
      ? svgElement("circle", {
          cx: segment.center + offsetX,
          cy: segment.center + offsetY,
          r: segment.radius,
          fill: color,
          class: "pie-segment"
        })
      : svgElement("path", {
          d: segment.path,
          fill: color,
          transform: `translate(${offsetX} ${offsetY})`,
          class: "pie-segment"
        });
    const title = svgElement("title");
    title.textContent = `${segment.label}: ${segment.amount} (${segment.percentage}%)`;
    shape.append(title);
    svg.append(shape);
  });
  if (options.centerLabel) {
    const center = svgElement("text", {
      x: width / 2,
      y: height / 2 + 5,
      "text-anchor": "middle",
      class: "pie-center-label"
    });
    center.textContent = options.centerLabel;
    svg.append(center);
  }
}

export function renderLineChart(svg, values, options = {}) {
  const width = options.width || 340;
  const height = options.height || 185;
  const points = buildLineGeometry(values, width, height);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren();
  if (!points.length) {
    const empty = svgElement("text", {
      x: width / 2,
      y: height / 2,
      "text-anchor": "middle",
      class: "chart-empty-label"
    });
    empty.textContent = options.emptyLabel || "No data";
    svg.append(empty);
    return;
  }

  for (let index = 0; index < 4; index += 1) {
    const y = 14 + (index / 3) * (height - 42);
    svg.append(svgElement("line", {
      x1: 20,
      y1: y,
      x2: width - 12,
      y2: y,
      class: "chart-grid-line"
    }));
  }

  const path = points.map((point, index) =>
    `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`
  ).join(" ");
  const area = `${path} L ${points.at(-1).x.toFixed(2)} ${points[0].baseline.toFixed(2)} L ${points[0].x.toFixed(2)} ${points[0].baseline.toFixed(2)} Z`;
  svg.append(svgElement("path", { d: area, class: "chart-area" }));
  svg.append(svgElement("path", { d: path, class: "chart-line" }));

  const labelIndexes = new Set([
    0,
    Math.floor((points.length - 1) / 2),
    points.length - 1
  ]);
  points.forEach((point, index) => {
    if (points.length <= 8 || index === points.length - 1) {
      svg.append(svgElement("circle", {
        cx: point.x,
        cy: point.y,
        r: 2.7,
        class: "chart-dot"
      }));
    }
    if (labelIndexes.has(index)) {
      const label = svgElement("text", {
        x: point.x,
        y: height - 7,
        "text-anchor": index === 0 ? "start" : index === points.length - 1 ? "end" : "middle",
        class: "chart-axis-label"
      });
      label.textContent = point.label;
      svg.append(label);
    }
  });
}

export function renderBarChart(svg, values, options = {}) {
  const width = options.width || 340;
  const height = options.height || 185;
  const left = 34;
  const right = 12;
  const top = 14;
  const bottom = 28;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren();

  if (!values.length) {
    const empty = svgElement("text", {
      x: width / 2,
      y: height / 2,
      "text-anchor": "middle",
      class: "chart-empty-label"
    });
    empty.textContent = options.emptyLabel || "No data";
    svg.append(empty);
    return;
  }

  const max = Math.max(...values.map(item => Number(item.amount) || 0), 1);
  const formatY = options.formatY || compactNumber;
  for (let index = 0; index < 4; index += 1) {
    const value = max * (1 - index / 3);
    const y = top + (index / 3) * plotHeight;
    svg.append(svgElement("line", {
      x1: left,
      y1: y,
      x2: width - right,
      y2: y,
      class: "chart-grid-line"
    }));
    const tick = svgElement("text", {
      x: left - 4,
      y: y + 3,
      "text-anchor": "end",
      class: "chart-axis-label"
    });
    tick.textContent = formatY(value);
    svg.append(tick);
  }
  const slot = plotWidth / values.length;
  const barWidth = Math.max(3, slot * 0.6);
  values.forEach((item, index) => {
    const value = Number(item.amount) || 0;
    if (value <= 0) return;
    const barHeight = Math.max(1.5, (value / max) * plotHeight);
    const x = left + slot * index + (slot - barWidth) / 2;
    const y = top + plotHeight - barHeight;
    const rect = svgElement("rect", {
      x: x.toFixed(2),
      y: y.toFixed(2),
      width: barWidth.toFixed(2),
      height: barHeight.toFixed(2),
      rx: 2,
      class: "chart-bar"
    });
    const title = svgElement("title");
    title.textContent = `${item.label}: ${value}`;
    rect.append(title);
    svg.append(rect);
  });

  const showAll = values.length <= 12;
  values.forEach((item, index) => {
    const show = showAll ||
      index === 0 ||
      index === Math.floor((values.length - 1) / 2) ||
      index === values.length - 1;
    if (!show) return;
    const label = svgElement("text", {
      x: left + slot * index + slot / 2,
      y: height - 7,
      "text-anchor": "middle",
      class: "chart-axis-label"
    });
    label.textContent = item.label;
    svg.append(label);
  });
}
