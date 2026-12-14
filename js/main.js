//Self-executing anonymous function keeps everything in local scope
(function(){

/* =====================================================================
   Configuration
   ===================================================================== */

//Measures (column names in data/act_by_state_2018_2025.csv)
var METRICS = [
	{key: "Tested",    short: "Participation",   unit: "%", max: 100,
	 desc: "Share of the state's graduates who took the ACT."},
	{key: "Composite", short: "Composite score", unit: "",  max: 36,
	 desc: "Average Composite score on the 1–36 ACT scale (the mean of English, Math, Reading and Science)."},
	{key: "EnglishBM", short: "English",         unit: "%", max: 100,
	 desc: "Share of tested graduates scoring 18 or higher in English, the college-readiness benchmark."},
	{key: "ReadingBM", short: "Reading",         unit: "%", max: 100,
	 desc: "Share of tested graduates scoring 22 or higher in Reading, the college-readiness benchmark."},
	{key: "MathBM",    short: "Math",            unit: "%", max: 100,
	 desc: "Share of tested graduates scoring 22 or higher in Math, the college-readiness benchmark."},
	{key: "ScienceBM", short: "Science",         unit: "%", max: 100,
	 desc: "Share of tested graduates scoring 23 or higher in Science, the college-readiness benchmark."}
];
var PARTICIPATION = METRICS[0],
	COMPOSITE = METRICS[1];

//Participation groups
var GROUPS = [
	{id: "high", name: "80–100% tested",   long: "Nearly all graduates tested (80–100%)", color: "var(--g-high)", test: function(p){ return p >= 80; }},
	{id: "mid",  name: "50–79% tested",    long: "Most graduates tested (50–79%)",        color: "var(--g-mid)",  test: function(p){ return p >= 50 && p < 80; }},
	{id: "low",  name: "Under 50% tested", long: "Fewer than half tested (under 50%)",   color: "var(--g-low)",  test: function(p){ return p < 50; }}
];

//Sequential blue ramp, light -> dark: the darker the state, the higher the value
var RAMP = ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#174a8f"];

//Fixed internal drawing sizes (SVG viewBox); CSS scales them to any screen
var MAP = {w: 960, h: 600};
var BAR = {w: 1200, h: 380, top: 26, right: 16, bottom: 34, left: 44};
var SCAT = {w: 640, h: 420, top: 16, right: 24, bottom: 46, left: 52};
var GRP = {w: 520, h: 210};
var TR = {w: 600, h: 300, top: 16, right: 70, bottom: 30, left: 44};

var REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var DURATION = REDUCED ? 0 : 700;
var PLAY_STEP = 1700;


/* =====================================================================
   State
   ===================================================================== */
var YEARS = [];
var byYear = {};         //year -> {rows: [...], national: row}
var series = {};         //state key -> {label, abbr, values: {year: row}}
var year, metric = COMPOSITE;
var rows = [];           //rows for the current year (50 states + D.C.)
var byName = {};         //current year: key -> row
var selected = null;     //key of the clicked state
var colorScale, classes;
var tableSort = {key: null, dir: -1};
var playTimer = null;

var mapSvg, barSvg, scatSvg, grpSvg, trendA, trendB;


/* =====================================================================
   Load data
   ===================================================================== */
window.onload = function(){
	Promise.all([
		d3.csv("data/act_by_state_2018_2025.csv"),
		d3.json("data/States.topojson")
	]).then(function(data){
		var states = topojson.feature(data[1], data[1].objects.States);
		var abbr = {"DistrictofColumbia": "DC"};
		states.features.forEach(function(f){ abbr[f.properties.NAME] = f.properties.STUSPS; });

		data[0].forEach(function(d){
			var y = +d.Year;
			if (!byYear[y]){ byYear[y] = {rows: [], national: null}; YEARS.push(y); }
			var key = d.State.replace(/[^A-Za-z]/g, "");
			var r = {key: key, NAME: key, label: d.State, abbr: abbr[key] || key.slice(0, 2).toUpperCase(), year: y};
			METRICS.forEach(function(m){ r[m.key] = d[m.key] === "" ? NaN : +d[m.key]; });
			if (d.State === "National"){ byYear[y].national = r; return; }
			r.group = groupOf(r.Tested);
			byYear[y].rows.push(r);
			if (!series[key]) series[key] = {key: key, label: d.State, abbr: r.abbr, values: {}};
			series[key].values[y] = r;
		});
		YEARS.sort(d3.ascending);
		year = YEARS[YEARS.length - 1];

		buildControls();
		buildMap(states);
		buildBars();
		buildTrends();
		buildScatter();
		buildGroups();
		buildTable();
		render(false);

		window.addEventListener("keydown", function(e){
			if (e.key === "Escape") select(null);
		});
	}).catch(function(err){
		console.error(err);
		d3.select("#mapWrap").append("p").attr("class", "sub").text("The data could not be loaded. Please open this page through a web server. (" + err + ")");
	});
};


/* =====================================================================
   Helpers
   ===================================================================== */
function groupOf(p){
	for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i].test(p)) return GROUPS[i];
	return GROUPS[2];
}

function val(r, m){ return r ? r[(m || metric).key] : NaN; }
function has(v){ return typeof v === "number" && !isNaN(v); }
function nat(m, y){ return val(byYear[y || year].national, m); }
function available(m, y){ return has(nat(m, y)); }

//The score shown against participation: the current measure, or the composite when the measure IS participation
function scoreMetric(){ return metric === PARTICIPATION ? COMPOSITE : metric; }

function fmt(v, m){
	m = m || metric;
	if (!has(v)) return "n/a";
	return m.unit === "%" ? Math.round(v) + "%" : d3.format(".1f")(v);
}

//signed difference: "+4 pts" for percentages, "+0.6" for the composite score
function fmtDelta(d, m){
	m = m || metric;
	if (!has(d)) return "";
	var s = d > 0.05 ? "+" : d < -0.05 ? "−" : "±";
	var a = Math.abs(d);
	if (m.unit === "%"){ a = Math.round(a); return s + a + (a === 1 ? " pt" : " pts"); }
	return s + d3.format(".1f")(a);
}
function deltaClass(d, m){
	if (m === PARTICIPATION || !has(d) || Math.abs(d) < 0.05) return "";
	return d > 0 ? "up" : "down";
}

//latest earlier year in which a measure was published
function prevYear(m, y){
	for (var i = YEARS.indexOf(y) - 1; i >= 0; i--) if (available(m, YEARS[i])) return YEARS[i];
	return null;
}
function prevVal(key, m){
	var py = prevYear(m, year);
	return py ? val(series[key].values[py], m) : NaN;
}

function rankOf(r, m){
	var v = val(r, m);
	return 1 + rows.filter(function(o){ return val(o, m) > v; }).length;
}

function sortedRows(m){
	return rows.filter(function(r){ return has(val(r, m)); })
		.sort(function(a, b){ return val(b, m) - val(a, m) || d3.ascending(a.label, b.label); });
}

function mean(list, m){ return d3.mean(list, function(r){ return val(r, m); }); }

//every value of a measure across all years (for scales held fixed over time)
function allValues(m){
	var out = [];
	YEARS.forEach(function(y){ byYear[y].rows.forEach(function(r){ if (has(val(r, m))) out.push(val(r, m)); }); });
	return out;
}

//vertical bar with 4px rounded top corners, anchored to the baseline
function barPath(x, y, w, h){
	var r = Math.max(0, Math.min(4, w / 2, h));
	return "M" + x + "," + (y + h) +
		"V" + (y + r) +
		"Q" + x + "," + y + " " + (x + r) + "," + y +
		"H" + (x + w - r) +
		"Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) +
		"V" + (y + h) + "Z";
}

function makeSvg(target, w, h, label){
	return d3.select(target).append("svg")
		.attr("viewBox", "0 0 " + w + " " + h)
		.attr("preserveAspectRatio", "xMidYMid meet")
		.attr("role", "img")
		.attr("aria-label", label);
}

function axisFmt(m){ return function(v){ return m.unit === "%" ? v + "%" : v; }; }


/* =====================================================================
   Controls
   ===================================================================== */
function buildControls(){
	var yb = d3.select("#yearButtons").selectAll("button")
		.data(YEARS)
		.enter()
		.append("button")
		.attr("type", "button")
		.attr("class", "chip year-chip")
		.attr("role", "radio")
		.on("click", function(y){ stopPlay(); setYear(y); });
	yb.append("span").attr("class", "y").text(function(y){ return y; });
	yb.append("span").attr("class", "v");

	d3.select("#metricButtons").selectAll("button")
		.data(METRICS)
		.enter()
		.append("button")
		.attr("type", "button")
		.attr("class", "chip")
		.attr("role", "radio")
		.text(function(m){ return m.short; })
		.on("click", function(m){
			metric = m;
			tableSort.key = null;
			render(true);
		});

	var names = d3.values(series).sort(function(a, b){ return d3.ascending(a.label, b.label); });
	d3.select("#stateSelect")
		.on("change", function(){ select(this.value || null); })
		.selectAll("option.st")
		.data(names)
		.enter()
		.append("option")
		.attr("class", "st")
		.attr("value", function(s){ return s.key; })
		.text(function(s){ return s.label; });

	d3.select("#playBtn").on("click", function(){
		if (playTimer) stopPlay(); else startPlay();
	});
}

function setYear(y){
	year = y;
	render(true);
}

function startPlay(){
	d3.select("#playBtn").classed("is-playing", true).attr("aria-label", "Pause");
	//restart from the first year when already at the end
	if (year === YEARS[YEARS.length - 1]) setYear(YEARS[0]);
	playTimer = setInterval(function(){
		var i = YEARS.indexOf(year);
		if (i >= YEARS.length - 1){ stopPlay(); return; }
		setYear(YEARS[i + 1]);
	}, PLAY_STEP);
}

function stopPlay(){
	clearInterval(playTimer);
	playTimer = null;
	d3.select("#playBtn").classed("is-playing", false).attr("aria-label", "Play through the years");
}


/* =====================================================================
   Linked highlighting & tooltip
   ===================================================================== */
function hover(key){
	d3.selectAll(".s-" + key).classed("is-hover", true);
	d3.selectAll(".allstates.s-" + key + ", .t-line.s-" + key).raise();
	showTip(key);
}

function unhover(){
	d3.selectAll(".is-hover").classed("is-hover", false);
	d3.selectAll(".allstates.is-selected").raise();
	d3.selectAll(".infolabel").remove();
}

function select(key){
	selected = key && series[key] ? key : null;
	d3.selectAll(".is-selected").classed("is-selected", false);
	if (selected){
		d3.selectAll(".s-" + selected).classed("is-selected", true);
		d3.selectAll(".allstates.s-" + selected).raise();
	}
	d3.select("#stateSelect").property("value", selected || "");
	renderBarLabels();
	renderScatterLabels();
	renderTrends(false);
	renderProfile();
}

function showTip(key){
	d3.selectAll(".infolabel").remove();
	var r = byName[key];
	if (!r) return;
	var v = val(r), html;
	html = "<div class='t-name'>" + r.label + " &middot; " + year + "</div>";
	if (has(v)){
		var py = prevYear(metric, year), pv = prevVal(key, metric);
		html += "<div class='t-val'>" + fmt(v) + "</div>" +
			"<div>" + metric.short + " &middot; rank " + rankOf(r) + " of " + sortedRows().length + "</div>" +
			"<div class='t-meta'>" + fmtDelta(v - nat(metric)) + " vs. U.S. (" + fmt(nat(metric)) + ")</div>";
		if (has(pv)) html += "<div class='t-meta'>" + fmtDelta(v - pv) + " since " + py + "</div>";
	} else {
		html += "<div class='t-meta'>" + metric.short + " not published for " + year + "</div>";
	}
	if (metric !== PARTICIPATION){
		html += "<div class='t-meta'>" + fmt(r.Tested, PARTICIPATION) + " of graduates tested</div>";
	}
	d3.select("body").append("div")
		.attr("class", "infolabel")
		.attr("role", "tooltip")
		.html(html);
	moveTip();
}

//keep the tooltip beside the pointer, flipped so it stays on screen
function moveTip(){
	var tip = d3.select(".infolabel");
	if (tip.empty() || !d3.event || d3.event.clientX === undefined) return;
	var box = tip.node().getBoundingClientRect(),
		cx = d3.event.clientX,
		cy = d3.event.clientY,
		x = cx + 14 + box.width > window.innerWidth ? cx - box.width - 14 : cx + 14,
		y = cy - box.height - 14 < 0 ? cy + 20 : cy - box.height - 14;
	tip.style("left", Math.max(4, x) + "px").style("top", y + "px");
}

//attach the shared hover/click behaviour; keyOf returns a state key for a datum
function interactive(sel, keyOf){
	keyOf = keyOf || function(d){ return d.key; };
	sel.on("mouseover", function(d){ hover(keyOf(d)); })
		.on("mousemove", moveTip)
		.on("mouseout", unhover)
		.on("click", function(d){
			var k = keyOf(d);
			select(selected === k ? null : k);
		});
}


/* =====================================================================
   Map
   ===================================================================== */
function buildMap(states){
	mapSvg = makeSvg("#mapWrap", MAP.w, MAP.h, "Choropleth map of the United States");

	var projection = d3.geoAlbersUsa().fitExtent([[10, 10], [MAP.w - 10, MAP.h - 10]], states);
	var path = d3.geoPath().projection(projection);

	//clicking the empty background clears the selection
	mapSvg.append("rect")
		.attr("width", MAP.w).attr("height", MAP.h)
		.attr("fill", "transparent")
		.on("click", function(){ select(null); });

	var paths = mapSvg.selectAll(".allstates")
		.data(states.features.filter(function(f){ return series[f.properties.NAME]; }))
		.enter()
		.append("path")
		.attr("class", function(f){ return "allstates s-" + f.properties.NAME; })
		.attr("d", path);
	paths.append("title").text(function(f){ return series[f.properties.NAME].label; });
	interactive(paths, function(f){ return f.properties.NAME; });
}

//natural breaks (ckmeans) over ALL years, so a colour means the same value in every year
function makeColorScale(){
	var values = allValues(metric);
	var clusters = ss.ckmeans(values, RAMP.length);
	var breaks = clusters.map(function(c){ return d3.min(c); }).slice(1);
	colorScale = d3.scaleThreshold().domain(breaks).range(RAMP);

	//legend classes and how many states fall in each this year
	var bounds = [d3.min(values)].concat(breaks).concat([d3.max(values)]);
	classes = RAMP.map(function(color, i){
		var lo = bounds[i], hi = bounds[i + 1];
		var n = rows.filter(function(r){ return colorScale(val(r)) === color; }).length;
		return {lo: lo, hi: hi, color: color, n: n, last: i === RAMP.length - 1};
	});
}

function renderMap(){
	d3.select("#mapYear").text(year);
	if (!available(metric)) return;
	makeColorScale();
	mapSvg.selectAll(".allstates")
		.style("fill", function(f){
			var r = byName[f.properties.NAME];
			return has(val(r)) ? colorScale(val(r)) : "var(--na)";
		});

	var items = d3.select("#legend").selectAll(".item")
		.data(classes)
		.join(function(enter){
			var item = enter.append("span").attr("class", "item");
			item.append("span").attr("class", "swatch");
			item.append("span").attr("class", "txt");
			return item;
		});
	items.select(".swatch").style("background", function(c){ return c.color; });
	items.select(".txt").text(function(c){
		var hi = c.last ? c.hi : c.hi - (metric.unit === "%" ? 1 : 0.1);
		return fmt(c.lo) + "–" + fmt(hi) + " (" + c.n + ")";
	});
}


/* =====================================================================
   Ranked bar chart
   ===================================================================== */
var bx, by;

function buildBars(){
	barSvg = makeSvg("#chartWrap", BAR.w, BAR.h, "Bar chart ranking every state");
	bx = d3.scaleBand().range([BAR.left, BAR.w - BAR.right]).paddingInner(0.18).paddingOuter(0.05);
	by = d3.scaleLinear().range([BAR.h - BAR.bottom, BAR.top]);

	barSvg.append("g").attr("class", "gridline").attr("transform", "translate(" + BAR.left + ",0)");
	barSvg.append("g").attr("class", "axis y").attr("transform", "translate(" + BAR.left + ",0)");
	barSvg.append("g").attr("class", "bars");
	barSvg.append("g").attr("class", "labels");
	var ref = barSvg.append("g").attr("class", "ref");
	ref.append("line").attr("class", "ref-line");
	ref.append("text").attr("class", "ref-label").attr("text-anchor", "end");
	barSvg.append("g").attr("class", "hits");
}

function renderBars(animate){
	if (!available(metric)) return;
	var data = sortedRows();
	var t = barSvg.transition().duration(animate ? DURATION : 0);
	bx.domain(data.map(function(r){ return r.key; }));
	by.domain([0, metric === COMPOSITE ? 30 : 100]);

	barSvg.select(".gridline").transition(t)
		.call(d3.axisLeft(by).ticks(5).tickSize(-(BAR.w - BAR.left - BAR.right)).tickFormat(""));
	barSvg.select(".axis.y").transition(t)
		.call(d3.axisLeft(by).ticks(5).tickFormat(axisFmt(metric)));

	var base = by(0), w = bx.bandwidth();
	barSvg.select(".bars").selectAll(".bar")
		.data(data, function(r){ return r.key; })
		.join(function(enter){
			return enter.append("path").attr("d", function(r){ return barPath(bx(r.key), base, w, 0); });
		})
		.attr("class", function(r){ return "bar s-" + r.key + (r.key === selected ? " is-selected" : ""); })
		.transition(t)
		.delay(function(r, i){ return animate ? i * 5 : 0; })
		.attr("d", function(r){ return barPath(bx(r.key), by(val(r)), w, base - by(val(r))); });

	barSvg.select(".labels").selectAll(".bar-label")
		.data(data, function(r){ return r.key; })
		.join("text")
		.attr("class", "bar-label")
		.attr("y", BAR.h - BAR.bottom + 16)
		.text(function(r){ return r.abbr; })
		.transition(t)
		.attr("x", function(r){ return bx(r.key) + w / 2; });
	renderBarLabels();

	//national reference line
	var ny = by(nat(metric));
	barSvg.select(".ref-line").transition(t)
		.attr("x1", BAR.left).attr("x2", BAR.w - BAR.right).attr("y1", ny).attr("y2", ny);
	barSvg.select(".ref-label").transition(t)
		.attr("x", BAR.w - BAR.right).attr("y", ny - 6)
		.text("U.S. " + fmt(nat(metric)));

	//full-height hit targets, much easier to hover than a thin bar
	var hits = barSvg.select(".hits").selectAll(".bar-hit")
		.data(data, function(r){ return r.key; })
		.join("rect")
		.attr("class", "bar-hit")
		.attr("y", BAR.top).attr("height", BAR.h - BAR.top)
		.attr("width", bx.step())
		.attr("x", function(r){ return bx(r.key) - (bx.step() - w) / 2; });
	interactive(hits);
}

function renderBarLabels(){
	barSvg.selectAll(".bar-label").classed("is-on", function(r){ return r.key === selected; });
	barSvg.selectAll(".bar").classed("is-selected", function(r){ return r.key === selected; });
}


/* =====================================================================
   Trend charts: every state over time, U.S. and the selected state on top
   ===================================================================== */
function buildTrends(){
	trendA = makeTrend("#trendA");
	trendB = makeTrend("#trendB");
}

function makeTrend(target){
	var svg = makeSvg(target, TR.w, TR.h, "Line chart of change over time");
	svg.append("rect").attr("class", "t-year");
	svg.append("g").attr("class", "gridline").attr("transform", "translate(" + TR.left + ",0)");
	svg.append("g").attr("class", "axis y").attr("transform", "translate(" + TR.left + ",0)");
	svg.append("g").attr("class", "axis x").attr("transform", "translate(0," + (TR.h - TR.bottom) + ")");
	svg.append("g").attr("class", "gaps");
	svg.append("g").attr("class", "lines");
	svg.append("g").attr("class", "hits");
	svg.append("path").attr("class", "t-nat");
	svg.append("g").attr("class", "nat-dots");
	svg.append("path").attr("class", "t-sel");
	svg.append("g").attr("class", "sel-dots");
	svg.append("g").attr("class", "ends");
	return svg;
}

function renderTrends(animate){
	var a = metric, b = metric === PARTICIPATION ? COMPOSITE : PARTICIPATION;
	d3.select("#trendTitleA").text(trendTitle(a));
	d3.select("#trendTitleB").text(trendTitle(b));
	drawTrend(trendA, a, animate);
	drawTrend(trendB, b, animate);

	var sub = "Every state's path in grey, the U.S. in gold" +
		(selected ? ", " + series[selected].label + " in blue." : ". Select a state to follow it.");
	if (metric !== COMPOSITE && metric !== PARTICIPATION) sub += " Gaps mark years ACT did not publish benchmark rates (2019, 2022).";
	d3.select("#trendSub").text(sub);
}

function trendTitle(m){
	return m === COMPOSITE ? "Average composite score" : m === PARTICIPATION ? "Share of graduates tested" : "% meeting the " + m.short + " benchmark";
}

function drawTrend(svg, m, animate){
	var t = svg.transition().duration(animate ? DURATION : 0);
	var x = d3.scalePoint().domain(YEARS).range([TR.left + 10, TR.w - TR.right]);
	var ext = d3.extent(allValues(m).concat(YEARS.map(function(y){ return nat(m, y); }).filter(has)));
	var y = d3.scaleLinear().domain(m.unit === "%" ? [0, 100] : [Math.floor(ext[0]) - 0.5, Math.ceil(ext[1]) + 0.5])
		.range([TR.h - TR.bottom, TR.top]).nice();

	var line = d3.line()
		.defined(function(d){ return has(d.v); })
		.x(function(d){ return x(d.y); })
		.y(function(d){ return y(d.v); });
	var pts = function(getRow){ return YEARS.map(function(yr){ return {y: yr, v: val(getRow(yr), m)}; }); };

	//current year band
	svg.select(".t-year").transition(t)
		.attr("x", x(year) - 16).attr("width", 32)
		.attr("y", TR.top - 6).attr("height", TR.h - TR.bottom - TR.top + 6).attr("rx", 6);

	svg.select(".gridline").transition(t)
		.call(d3.axisLeft(y).ticks(5).tickSize(-(TR.w - TR.left - TR.right)).tickFormat(""));
	svg.select(".axis.y").transition(t).call(d3.axisLeft(y).ticks(5).tickFormat(axisFmt(m)));
	svg.select(".axis.x").call(d3.axisBottom(x).tickFormat(function(v){ return "’" + String(v).slice(2); }));

	//years with no published value
	svg.select(".gaps").selectAll("text")
		.data(YEARS.filter(function(yr){ return !available(m, yr); }))
		.join("text")
		.attr("class", "t-gap")
		.attr("x", function(yr){ return x(yr); })
		.attr("y", TR.top + 10)
		.text("n/a");

	var all = d3.values(series);
	svg.select(".lines").selectAll(".t-line")
		.data(all, function(s){ return s.key; })
		.join("path")
		.attr("class", function(s){ return "t-line s-" + s.key; })
		.transition(t)
		.attr("d", function(s){ return line(pts(function(yr){ return s.values[yr]; })); });

	var hits = svg.select(".hits").selectAll(".t-hit")
		.data(all, function(s){ return s.key; })
		.join("path")
		.attr("class", "t-hit")
		.attr("d", function(s){ return line(pts(function(yr){ return s.values[yr]; })); });
	interactive(hits);

	//U.S. line
	var natPts = pts(function(yr){ return byYear[yr].national; });
	svg.select(".t-nat").transition(t).attr("d", line(natPts));
	svg.select(".nat-dots").selectAll("circle")
		.data(natPts.filter(function(d){ return has(d.v); }), function(d){ return d.y; })
		.join("circle")
		.attr("class", "t-nat-dot")
		.attr("r", function(d){ return d.y === year ? 5 : 3.5; })
		.transition(t)
		.attr("cx", function(d){ return x(d.y); })
		.attr("cy", function(d){ return y(d.v); });

	//selected state
	var selPts = selected ? pts(function(yr){ return series[selected].values[yr]; }) : [];
	svg.select(".t-sel").style("display", selected ? null : "none")
		.transition(t).attr("d", selected ? line(selPts) : null);
	var sd = svg.select(".sel-dots").selectAll("circle")
		.data(selPts.filter(function(d){ return has(d.v); }), function(d){ return d.y; })
		.join("circle")
		.attr("class", "t-sel-dot")
		.attr("r", function(d){ return d.y === year ? 5 : 3.5; })
		.attr("cx", function(d){ return x(d.y); })
		.attr("cy", function(d){ return y(d.v); });
	sd.selectAll("title").data(function(d){ return [d]; }).join("title")
		.text(function(d){ return series[selected].label + " " + d.y + ": " + fmt(d.v, m); });

	//end labels, nudged apart when they would collide
	var ends = [];
	var lastNat = natPts.filter(function(d){ return has(d.v); }).pop();
	if (lastNat) ends.push({cls: "nat", text: "U.S. " + fmt(lastNat.v, m), y: y(lastNat.v)});
	var lastSel = selPts.filter(function(d){ return has(d.v); }).pop();
	if (lastSel) ends.push({cls: "sel", text: series[selected].abbr + " " + fmt(lastSel.v, m), y: y(lastSel.v)});
	if (ends.length === 2 && Math.abs(ends[0].y - ends[1].y) < 14){
		var mid = (ends[0].y + ends[1].y) / 2, up = ends[0].y <= ends[1].y ? 0 : 1;
		ends[up].y = mid - 7; ends[1 - up].y = mid + 7;
	}
	svg.select(".ends").selectAll("text")
		.data(ends, function(d){ return d.cls; })
		.join("text")
		.attr("class", function(d){ return "t-end " + d.cls; })
		.attr("x", TR.w - TR.right + 8)
		.text(function(d){ return d.text; })
		.transition(t)
		.attr("y", function(d){ return d.y + 4; });
}


/* =====================================================================
   Scatter: participation vs. score
   ===================================================================== */
var sx, sy;

function buildScatter(){
	scatSvg = makeSvg("#scatterWrap", SCAT.w, SCAT.h, "Scatter plot of participation against score");
	sx = d3.scaleLinear().domain([0, 100]).range([SCAT.left, SCAT.w - SCAT.right]);
	sy = d3.scaleLinear().range([SCAT.h - SCAT.bottom, SCAT.top]);

	scatSvg.append("g").attr("class", "gridline y").attr("transform", "translate(" + SCAT.left + ",0)");
	scatSvg.append("g").attr("class", "axis x").attr("transform", "translate(0," + (SCAT.h - SCAT.bottom) + ")")
		.call(d3.axisBottom(sx).ticks(5).tickFormat(function(v){ return v + "%"; }));
	scatSvg.append("g").attr("class", "axis y").attr("transform", "translate(" + SCAT.left + ",0)");
	scatSvg.append("text").attr("class", "axis-title")
		.attr("x", (SCAT.left + SCAT.w - SCAT.right) / 2).attr("y", SCAT.h - 8)
		.attr("text-anchor", "middle").text("Share of graduates tested");
	scatSvg.append("text").attr("class", "axis-title y-title")
		.attr("transform", "rotate(-90)").attr("x", -(SCAT.top + SCAT.h - SCAT.bottom) / 2).attr("y", 14)
		.attr("text-anchor", "middle");
	scatSvg.append("path").attr("class", "trend");
	scatSvg.append("g").attr("class", "dots");
	scatSvg.append("g").attr("class", "national");
	scatSvg.append("g").attr("class", "dot-labels");
	scatSvg.append("g").attr("class", "hits");

	d3.select("#groupLegend").selectAll(".item")
		.data(GROUPS)
		.enter()
		.append("span").attr("class", "item")
		.html(function(g){ return "<span class='ldot' style='background:" + g.color + "'></span>" + g.name; });
	d3.select("#groupLegend").append("span").attr("class", "item")
		.html("<span class='ldot' style='border:2px solid var(--accent)'></span>U.S. national");
}

function regression(m){
	var list = rows.filter(function(r){ return has(val(r, m)); });
	var pts = list.map(function(r){ return [r.Tested, val(r, m)]; });
	return {
		r: ss.sampleCorrelation(pts.map(function(p){ return p[0]; }), pts.map(function(p){ return p[1]; })),
		line: ss.linearRegressionLine(ss.linearRegression(pts))
	};
}

function renderScatter(animate){
	var m = scoreMetric();
	d3.select("#scatterTitle").text("Participation vs. " + (m === COMPOSITE ? "composite score" : m.short + " benchmark") + ", " + year);
	if (!available(m)) return;

	var t = scatSvg.transition().duration(animate ? DURATION : 0);
	//y range held fixed across years so the dots visibly move when the year changes
	var ext = d3.extent(allValues(m));
	var pad = (ext[1] - ext[0]) * 0.06;
	sy.domain([ext[0] - pad, ext[1] + pad]).nice();

	scatSvg.select(".gridline.y").transition(t)
		.call(d3.axisLeft(sy).ticks(6).tickSize(-(SCAT.w - SCAT.left - SCAT.right)).tickFormat(""));
	scatSvg.select(".axis.y").transition(t).call(d3.axisLeft(sy).ticks(6).tickFormat(axisFmt(m)));
	scatSvg.select(".y-title").text(m === COMPOSITE ? "Average composite score" : "% meeting " + m.short + " benchmark");

	var reg = regression(m);
	var xr = d3.extent(rows, function(r){ return r.Tested; });
	scatSvg.select(".trend").transition(t)
		.attr("d", d3.line()([[sx(xr[0]), sy(reg.line(xr[0]))], [sx(xr[1]), sy(reg.line(xr[1]))]]));

	var data = rows.filter(function(r){ return has(val(r, m)); });
	scatSvg.select(".dots").selectAll(".dot")
		.data(data, function(r){ return r.key; })
		.join("circle")
		.attr("class", function(r){ return "dot s-" + r.key + (r.key === selected ? " is-selected" : ""); })
		.attr("r", 6)
		.style("fill", function(r){ return r.group.color; })
		.transition(t)
		.attr("cx", function(r){ return sx(r.Tested); })
		.attr("cy", function(r){ return sy(val(r, m)); });

	//national point, drawn as a ring
	var nx = sx(nat(PARTICIPATION)), ny = sy(nat(m));
	scatSvg.select(".national").selectAll("circle").data([0]).join("circle")
		.attr("r", 7).attr("fill", "none").attr("stroke", "var(--accent)").attr("stroke-width", 2.5)
		.transition(t).attr("cx", nx).attr("cy", ny);
	scatSvg.select(".national").selectAll("text").data([0]).join("text")
		.attr("class", "ref-label")
		.text("U.S. " + fmt(nat(m), m))
		.transition(t).attr("x", nx + 11).attr("y", ny + 4);

	var hits = scatSvg.select(".hits").selectAll(".dot-hit")
		.data(data, function(r){ return r.key; })
		.join("circle")
		.attr("class", "dot-hit")
		.attr("r", 12)
		.attr("cx", function(r){ return sx(r.Tested); })
		.attr("cy", function(r){ return sy(val(r, m)); });
	interactive(hits);

	var strength = Math.abs(reg.r) >= 0.7 ? "strong" : Math.abs(reg.r) >= 0.4 ? "moderate" : "weak";
	d3.select("#scatterSub").html(
		"Correlation <b>r = " + d3.format(".2f")(reg.r).replace("-", "−") + "</b>, a " + strength +
		(reg.r < 0 ? " negative" : " positive") + " link: " +
		(reg.r < 0 ? "the more graduates a state tests, the lower its results tend to be." : "results rise with participation.") +
		" The line is a least-squares fit; the vertical scale is the same for every year.");

	renderScatterLabels();
}

//direct labels only for the extremes and the selected state
function renderScatterLabels(){
	var m = scoreMetric();
	if (!available(m)) return;
	var s = sortedRows(m);
	var picks = [s[0], s[s.length - 1]];
	if (selected && byName[selected] && picks.indexOf(byName[selected]) < 0) picks.push(byName[selected]);

	scatSvg.select(".dot-labels").selectAll("text")
		.data(picks, function(r){ return r.key; })
		.join("text")
		.attr("class", "dot-label")
		.attr("text-anchor", function(r){ return r.Tested > 80 ? "end" : "start"; })
		.attr("x", function(r){ return sx(r.Tested) + (r.Tested > 80 ? -11 : 11); })
		.attr("y", function(r){ return sy(val(r, m)) + 4; })
		.text(function(r){ return r.label; });
	scatSvg.selectAll(".dot").classed("is-selected", function(r){ return r.key === selected; });
}


/* =====================================================================
   Participation-group comparison
   ===================================================================== */
function buildGroups(){
	grpSvg = makeSvg("#groupWrap", GRP.w, GRP.h, "Average by participation group");
}

function groupData(m){
	return GROUPS.map(function(g){
		var members = rows.filter(function(r){ return r.group === g && has(val(r, m)); });
		return {g: g, n: members.length, avg: members.length ? mean(members, m) : NaN};
	});
}

function renderGroups(animate){
	var m = scoreMetric();
	d3.select("#groupSub").text("Average " + (m === COMPOSITE ? "composite score" : m.short + " benchmark rate") +
		" in " + year + ", across states grouped by how many graduates took the test.");
	if (!available(m)) return;
	var t = grpSvg.transition().duration(animate ? DURATION : 0);
	var data = groupData(m);
	var left = 0, right = 64, rowH = 62;
	var x = d3.scaleLinear().domain([0, m === COMPOSITE ? 30 : 100]).range([left, GRP.w - right]);

	var rowsSel = grpSvg.selectAll(".grp")
		.data(data)
		.join(function(enter){
			var gEl = enter.append("g").attr("class", "grp");
			var name = gEl.append("text").attr("class", "group-name").attr("y", 14);
			name.append("tspan").attr("class", "nm");
			name.append("tspan").attr("class", "group-meta").attr("dx", 8);
			gEl.append("rect").attr("y", 24).attr("height", 18).attr("rx", 4)
				.attr("x", left).attr("width", GRP.w - right - left).style("fill", "var(--grid)");
			gEl.append("rect").attr("class", "group-bar").attr("y", 24).attr("height", 18).attr("rx", 4).attr("x", left).attr("width", 0);
			gEl.append("line").attr("class", "ref-line").attr("y1", 20).attr("y2", 46);
			gEl.append("text").attr("class", "group-val").attr("y", 39).attr("x", GRP.w).attr("text-anchor", "end");
			return gEl;
		})
		.attr("transform", function(d, i){ return "translate(0," + (i * rowH) + ")"; });

	rowsSel.select(".nm").text(function(d){ return d.g.long; });
	rowsSel.select(".group-meta").text(function(d){ return d.n + (d.n === 1 ? " state" : " states"); });
	rowsSel.select(".group-bar").style("fill", function(d){ return d.g.color; })
		.transition(t).attr("width", function(d){ return has(d.avg) ? x(d.avg) - left : 0; });
	rowsSel.select(".group-val").text(function(d){ return has(d.avg) ? fmt(d.avg, m) : "—"; });

	var nx = x(nat(m));
	rowsSel.select(".ref-line").transition(t).attr("x1", nx).attr("x2", nx);
	grpSvg.selectAll(".ref-label").data([0]).join("text")
		.attr("class", "ref-label").attr("text-anchor", "middle")
		.text("U.S. " + fmt(nat(m), m))
		.transition(t).attr("x", nx).attr("y", rowH * 2 + 64);
}


/* =====================================================================
   KPI tiles, year chips and written insights
   ===================================================================== */
function renderKpis(){
	var avail = available(metric);
	var s = sortedRows(), top = s[0], bottom = s[s.length - 1];
	var py = prevYear(metric, year);
	var natNow = nat(metric), natPrev = py ? nat(metric, py) : NaN;
	var natNote = !avail ? "Not published for " + year
		: has(natPrev) ? "<span class='" + deltaClass(natNow - natPrev, metric) + "'>" + fmtDelta(natNow - natPrev) + "</span> since " + py
		: "First year in this series";

	var tiles = avail ? [
		{label: "U.S. national, " + year, value: fmt(natNow), note: natNote},
		{label: "Highest", value: fmt(val(top)), note: top.label + tieNote(s, val(top))},
		{label: "Lowest", value: fmt(val(bottom)), note: bottom.label + tieNote(s, val(bottom))},
		{label: "Above the U.S. figure", value: s.filter(function(r){ return val(r) > natNow; }).length + " of " + s.length,
		 note: "50 states and D.C. · median " + fmt(d3.median(s, function(r){ return val(r); }))}
	] : [
		{label: "U.S. national, " + year, value: "n/a", note: natNote},
		{label: "Highest", value: "—", note: "No state data"},
		{label: "Lowest", value: "—", note: "No state data"},
		{label: "Above the U.S. figure", value: "—", note: "Pick another year or measure"}
	];

	var k = d3.select("#kpis").selectAll(".kpi")
		.data(tiles)
		.join(function(enter){
			var el = enter.append("div").attr("class", "kpi");
			el.append("div").attr("class", "label");
			el.append("div").attr("class", "value");
			el.append("div").attr("class", "note");
			return el;
		});
	k.select(".label").text(function(d){ return d.label; });
	k.select(".value").text(function(d){ return d.value; });
	k.select(".note").html(function(d){ return d.note; });
}

function tieNote(sorted, v){
	var n = sorted.filter(function(r){ return val(r) === v; }).length;
	return n > 1 ? " and " + (n - 1) + " other" + (n > 2 ? "s" : "") + " (tied)" : "";
}

function renderInsights(){
	var m = scoreMetric(), items = [];
	var first = YEARS.filter(function(y){ return available(metric, y); })[0];
	var name = m === COMPOSITE ? "composite score" : m.short + " benchmark rate";

	if (!available(m)){
		items.push("ACT did not publish state <b>" + m.short + " benchmark</b> rates for the class of " + year +
			". Choose another year, or switch to Composite score or Participation.");
	} else {
		var s = sortedRows(m), gap = val(s[0], m) - val(s[s.length - 1], m);
		items.push("<b>" + s[0].label + "</b> leads on " + name + " (" + fmt(val(s[0], m), m) + ") and <b>" +
			s[s.length - 1].label + "</b> trails (" + fmt(val(s[s.length - 1], m), m) + "), a gap of " +
			(m.unit === "%" ? Math.round(gap) + " percentage points." : d3.format(".1f")(gap) + " points."));

		var gd = groupData(m), hi = gd[0], lo = gd[2];
		if (has(hi.avg) && has(lo.avg)){
			items.push("States testing under half their graduates average <b>" + fmt(lo.avg, m) + "</b>, against <b>" +
				fmt(hi.avg, m) + "</b> where nearly everyone tests (" + hi.n + " states). Selective testing pushes averages up.");
		}

		//biggest movers since the last published year
		var py = prevYear(m, year);
		if (py){
			var moves = rows.map(function(r){
				var p = series[r.key].values[py];
				return {r: r, d: val(r, m) - val(p, m), dp: r.Tested - p.Tested};
			}).filter(function(o){ return has(o.d); }).sort(function(a, b){ return b.d - a.d; });
			var upM = moves[0], downM = moves[moves.length - 1];
			items.push("Since " + py + ", <b>" + upM.r.label + "</b> rose most (" + fmtDelta(upM.d, m) + ", participation " +
				fmtDelta(upM.dp, PARTICIPATION) + ") and <b>" + downM.r.label + "</b> fell most (" + fmtDelta(downM.d, m) +
				", participation " + fmtDelta(downM.dp, PARTICIPATION) + ").");
		}
	}

	//national story across the whole period
	var lastY = YEARS.filter(function(y){ return available(metric, y); }).pop();
	if (first && lastY && first !== lastY){
		items.push("Nationally, " + (metric === PARTICIPATION ? "participation" : name) + " went from <b>" + fmt(nat(metric, first)) +
			"</b> in " + first + " to <b>" + fmt(nat(metric, lastY)) + "</b> in " + lastY +
			(metric === PARTICIPATION ? "." : ", while the share of graduates tested fell from " +
			fmt(nat(PARTICIPATION, first), PARTICIPATION) + " to " + fmt(nat(PARTICIPATION, lastY), PARTICIPATION) + "."));
	}

	d3.select("#insights").selectAll("li")
		.data(items)
		.join("li")
		.html(function(d){ return d; });
}


/* =====================================================================
   State profile
   ===================================================================== */
function renderProfile(){
	var el = d3.select("#profile").html("");

	if (!selected){
		el.append("h2").text("State profile");
		el.append("p").attr("class", "empty").html(
			"<b>Click any state</b> on the map, a bar, a dot or a trend line (or use <b>Find a state</b>) to see all six measures " +
			"for " + year + " next to the U.S. figure, the change since the previous year, and the states tested at a similar rate.");
		el.append("p").attr("class", "empty").html(
			"Nationally in " + year + ", <b>" + fmt(nat(PARTICIPATION), PARTICIPATION) + "</b> of graduates took the ACT and averaged <b>" +
			fmt(nat(COMPOSITE), COMPOSITE) + "</b>. Press <b>▶</b> to watch 2018–2025 unfold.");
		return;
	}

	var r = byName[selected];
	el.append("h2").text(r.label + ", " + year);

	var badges = el.append("div").attr("class", "badges");
	badges.append("span").attr("class", "badge")
		.html("<span class='ldot' style='background:" + r.group.color + "'></span>" + r.group.name);
	badges.append("span").attr("class", "badge")
		.text("Composite rank " + rankOf(r, COMPOSITE) + " of " + rows.length);

	var list = el.append("ul").attr("class", "metric-rows");
	METRICS.forEach(function(m){
		var v = val(r, m), d = v - nat(m);
		var li = list.append("li");
		li.append("span").attr("class", "m-name" + (m === metric ? " is-on" : "")).text(m.short);
		var right = li.append("span").attr("class", "m-val");
		if (!has(v)){
			right.append("span").attr("class", "m-na").text("not published");
			li.append("div").attr("class", "track");
			return;
		}
		right.append("span").text(fmt(v, m));
		//participation is context, not a score: no good/bad colouring
		right.append("span").attr("class", "m-delta " + deltaClass(d, m)).text(fmtDelta(d, m) + " vs U.S.");
		var track = li.append("div").attr("class", "track");
		track.append("div").attr("class", "fill").style("width", (v / m.max * 100) + "%");
		track.append("div").attr("class", "nat").style("left", (nat(m) / m.max * 100) + "%");
	});
	el.append("p").attr("class", "key-note").html("<i></i>marks the U.S. national figure for " + year + ".");

	//peers: similar share of graduates tested, the fairest comparison
	var p = r.Tested;
	var peers = rows.filter(function(o){ return o !== r && Math.abs(o.Tested - p) <= 7; })
		.sort(function(a, b){ return Math.abs(a.Tested - p) - Math.abs(b.Tested - p) || b.Composite - a.Composite; })
		.slice(0, 8);

	var box = el.append("div").attr("class", "peers");
	box.append("h3").text("Fair comparisons");
	if (!peers.length){
		box.append("p").text("No other state tested within 7 points of " + fmt(p, PARTICIPATION) + " in " + year + ".");
		return;
	}
	var better = peers.filter(function(o){ return o.Composite > r.Composite; }).length;
	box.append("p").html("States testing within 7 points of " + fmt(p, PARTICIPATION) + ". " + r.label + " out-scores <b>" +
		(peers.length - better) + " of " + peers.length + "</b> on the composite score.");
	box.append("div").attr("class", "peer-list")
		.selectAll("button")
		.data(peers)
		.enter()
		.append("button")
		.attr("type", "button")
		.attr("class", "peer")
		.text(function(o){ return o.label + " · " + fmt(o.Composite, COMPOSITE); })
		.on("click", function(o){ select(o.key); });
}


/* =====================================================================
   Table view (every value, readable without hovering)
   ===================================================================== */
var TABLE_COLS;

function buildTable(){
	TABLE_COLS = [{key: "label", short: "State"}].concat(METRICS).concat([{key: "delta", short: "Change"}]);
	var table = d3.select("#dataTable");
	table.append("thead").append("tr")
		.selectAll("th")
		.data(TABLE_COLS)
		.enter()
		.append("th")
		.attr("scope", "col")
		.on("click", function(c){
			tableSort.dir = tableSort.key === c.key ? -tableSort.dir : (c.key === "label" ? 1 : -1);
			tableSort.key = c.key;
			renderTable();
		});
	table.append("tbody");
	table.append("tfoot");
}

function renderTable(){
	d3.select("#tableYear").text(year);
	var py = prevYear(metric, year);
	var deltaOf = function(r){ return py ? val(r) - val(series[r.key].values[py]) : NaN; };
	var key = tableSort.key || metric.key,
		dir = tableSort.key ? tableSort.dir : -1;
	var get = function(r){ return key === "delta" ? deltaOf(r) : r[key]; };
	var data = rows.slice().sort(function(a, b){
		if (key === "label") return dir * d3.ascending(a.label, b.label);
		var va = get(a), vb = get(b);
		if (!has(va)) return 1;
		if (!has(vb)) return -1;
		return dir * (va - vb);
	});

	d3.select("#dataTable thead").selectAll("th")
		.text(function(c){ return c.key === "delta" ? metric.short + " vs " + (py || "—") : c.short; })
		.classed("sorted", function(c){ return c.key === key; })
		.attr("aria-sort", function(c){ return c.key === key ? (dir > 0 ? "ascending" : "descending") : null; });

	var cells = function(r, isNat){
		return [r.label].concat(METRICS.map(function(m){ return fmt(val(r, m), m); }))
			.concat([isNat ? (py ? fmtDelta(nat(metric) - nat(metric, py)) : "") : (has(deltaOf(r)) ? fmtDelta(deltaOf(r)) : "—")]);
	};

	var tr = d3.select("#dataTable tbody").selectAll("tr")
		.data(data, function(r){ return r.key; })
		.join("tr")
		.attr("class", function(r){ return "s-" + r.key + (r.key === selected ? " is-selected" : ""); })
		.on("click", function(r){ select(r.key); })
		.order();
	tr.selectAll("td")
		.data(function(r){ return cells(r, false); })
		.join("td")
		.text(function(d){ return d; });

	d3.select("#dataTable tfoot").selectAll("tr").data([0]).join("tr").attr("class", "national")
		.selectAll("td")
		.data(cells({label: "United States", Tested: nat(PARTICIPATION), Composite: nat(COMPOSITE),
			EnglishBM: nat(METRICS[2]), ReadingBM: nat(METRICS[3]), MathBM: nat(METRICS[4]), ScienceBM: nat(METRICS[5])}, true))
		.join("td")
		.text(function(d){ return d; });
}


/* =====================================================================
   Render everything for the current year and measure
   ===================================================================== */
function render(animate){
	rows = byYear[year].rows;
	byName = {};
	rows.forEach(function(r){ byName[r.key] = r; });

	unhover();
	var avail = available(metric);
	d3.select("body").classed("metric-na", !avail);
	d3.selectAll(".na-msg").html("ACT did not publish state <b>" + metric.short + " benchmark</b> rates for " + year +
		". Pick another year, or switch to <b>Composite score</b> or <b>Participation</b>.");

	d3.selectAll("#yearButtons .chip")
		.attr("aria-checked", function(y){ return y === year; })
		.classed("is-na", function(y){ return !available(metric, y); })
		.select(".v").text(function(y){ return available(metric, y) ? "U.S. " + fmt(nat(metric, y)) : "n/a"; });
	d3.selectAll("#metricButtons .chip")
		.attr("aria-checked", function(m){ return m === metric; })
		.classed("is-na", function(m){ return !available(m); })
		.attr("title", function(m){ return available(m) ? null : "Not published for " + year; });

	d3.select("#metricDesc").text(metric.desc + " Class of " + year + ".");
	d3.select("#mapTitle").text(metric === COMPOSITE ? "Average composite ACT score" :
		metric === PARTICIPATION ? "Share of graduates who took the ACT" : "Share meeting the " + metric.short + " benchmark");
	d3.select("#chartTitle").text("Every state ranked by " + metric.short.toLowerCase() + ", " + year);

	renderMap();
	renderBars(animate);
	renderScatter(animate);
	renderGroups(animate);
	renderKpis();
	renderInsights();
	renderTable();
	select(selected);
}

})();
