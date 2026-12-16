/* Unified BH & Dynamical Age Plotly Diagnostics Module (extracted from bh-likelihood.html) */
window.BHDiagnostics = (function () {

            const residualSource = window.BH_LIKELIHOOD_FIGURE;
            const structureSource = window.BH_LIKELIHOOD_STRUCTURE_FIGURE;
            let plotEl = null;
            let initialized = false;
            let onSelectCb = null;
            let figureEl, switchEl, planeEl, groupingCluster, kpiGroupLabel, axisGuideHeading, axisGuideBody, searchInput, searchStatus, searchNameList;
            if (!residualSource || !structureSource) {
                return { init() {}, resize() {}, setSearch() {}, extractScores() { return {}; } };
            }

            const HIST_NBINS = [14, 14, 14, 14, 14, 14, 14, 14];
            const HIST_TITLES = [
                'bh_candidate_score', 'bh_likelihood_score', 'log10(mass_msun)', 'concentration_c',
                'log10(rc_over_rh)', 'log10(vesc_kms)', 'age_gyr', '[Fe/H]'
            ];
            const GREY = '#898781';
            const AXIS_FONT = 'Inter, sans-serif';
            const PLOT_OPTS = {
                responsive: true,
                displaylogo: false,
                modeBarButtonsToRemove: ['lasso2d', 'select2d']
            };

            const groupingButtons = (residualSource.layout.updatemenus && residualSource.layout.updatemenus[0] &&
                residualSource.layout.updatemenus[0].buttons) || [];
            const groupings = groupingButtons.map((btn) => ({
                label: btn.label,
                visible: btn.args[0].visible,
                title: (btn.args[1] && btn.args[1].title) || btn.label
            }));

            const HIST_GUIDE =
                '<p style="margin-bottom:0.55rem">The eight histograms are the same in every figure. Hover a point to light its bin; grey bins are the full sample.</p>' +
                '<dl class="hist-glossary">' +
                '<div><dt>bh_candidate_score</dt><dd>Rank-like score for being a black-hole host candidate.</dd></div>' +
                '<div><dt>bh_likelihood_score</dt><dd>Model BH-retention likelihood. This is the colour scale on the structure figure.</dd></div>' +
                '<div><dt>log10(mass_msun)</dt><dd>Present-day cluster mass, log<sub>10</sub>(M<sub>☉</sub>).</dd></div>' +
                '<div><dt>concentration_c</dt><dd>King concentration c ≈ log(r<sub>t</sub> / r<sub>c</sub>). Larger → more centrally concentrated.</dd></div>' +
                '<div><dt>log10(rc_over_rh)</dt><dd>Log puffiness, log<sub>10</sub>(r<sub>c</sub> / r<sub>h,m</sub>). Same ratio as the puffiness scatter axis.</dd></div>' +
                '<div><dt>log10(vesc_kms)</dt><dd>Present-day escape speed, log<sub>10</sub>(v<sub>esc</sub> / km s<sup>−1</sup>).</dd></div>' +
                '<div><dt>age_gyr</dt><dd>Cluster age in Gyr.</dd></div>' +
                '<div><dt>[Fe/H]</dt><dd>Metallicity. More negative is more metal-poor.</dd></div>' +
                '</dl>';

            const DYN = window.GC_DYNAMICAL_AGE || {};
            const DYN_HISTS = window.GC_DYNAMICAL_HISTS || {};
            let ageGyr = 12;
            let showHists = false;
            let colourBy = 'mass';
            let showTags = true;
            const MASS_LO = Math.log10(5e2);
            const MASS_HI = Math.log10(5e6);
            /* mass ramp, log 5e2..5e6: deep blue -> teal -> pale mint (legible on the dark plot) */
            const MASS_RAMP = [[47, 95, 168], [58, 166, 160], [232, 248, 236]];
            const MASS_SCALE = MASS_RAMP.map((c, i) => [i / 2, 'rgb(' + c.join(',') + ')']);
            function rampAt(x) {
                x = Math.min(1, Math.max(0, x));
                const k = x < 0.5 ? 0 : 1;
                const u = x < 0.5 ? x * 2 : (x - 0.5) * 2;
                const a = MASS_RAMP[k], b = MASS_RAMP[k + 1];
                return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * u)).join(',') + ')';
            }

            /* Per-cluster colour variables, read from the structure figure's own traces. */
            const VALUES = {};
            function computeValues() {
                if (Object.keys(VALUES).length) return;
                const src = structureSource;
                const fehCentres = decodeArray(src.data[13].x);
                const candCentres = decodeArray(src.data[6].x);
                const feh = {}, bhl = {}, bhc = {};
                [0, 2, 4].forEach((i) => {
                    const scores = decodeArray(src.data[i].marker.color);
                    rowsOf(src.data[i].customdata).forEach((row, k) => {
                        const b = parseInt(row[10], 10);
                        feh[row[0]] = (b >= 0 && b < fehCentres.length) ? fehCentres[b] : null;
                        const c = parseInt(row[3], 10);
                        bhc[row[0]] = (c >= 0 && c < candCentres.length) ? candCentres[c] : null;
                        bhl[row[0]] = typeof scores[k] === 'number' ? scores[k] : null;
                    });
                });
                Object.keys(DYN).forEach((n) => {
                    VALUES[n] = {
                        mass: DYN[n].mass, conc: DYN[n].conc, vesc: DYN[n].vesc,
                        feh: feh[n] != null ? feh[n] : null,
                        bhl: bhl[n] != null ? bhl[n] : null,
                        bhc: bhc[n] != null ? bhc[n] : null
                    };
                });
            }
            const sub = (n) => '10<sup>' + n + '</sup>';
            const COLOUR_OPTIONS = [
                { id: 'mass', field: 'mass', label: 'Mass', title: 'Present-day<br>mass (M\u2609)', get: (v) => Math.log10(v.mass),
                  lo: MASS_LO, hi: MASS_HI, tickvals: [3, 4, 5, 6], ticktext: [sub(3), sub(4), sub(5), sub(6)] },
                { id: 'conc', field: 'conc', label: 'Concentration', title: 'Concentration<br>c', get: (v) => v.conc },
                { id: 'vesc', field: 'vesc', label: 'Escape velocity', title: 'v<sub>esc</sub><br>(km s<sup>\u22121</sup>)', get: (v) => Math.log10(v.vesc),
                  ticks: [2, 5, 10, 20, 50, 100].map((x) => [Math.log10(x), String(x)]) },
                { id: 'feh', field: 'feh', label: '[Fe/H]', title: '[Fe/H]<br>(binned)', get: (v) => v.feh },
                { id: 'bhl', field: 'bhl', label: 'BH likelihood', title: 'BH likelihood<br>score', get: (v) => v.bhl },
                { id: 'bhc', field: 'bhc', label: 'BH candidate score', title: 'BH candidate<br>score (binned)', get: (v) => v.bhc }
            ];
            function colourOption() { return COLOUR_OPTIONS.find((o) => o.id === colourBy) || COLOUR_OPTIONS[0]; }
            /* Colour range: fixed for mass, 2nd-98th percentile of the sample for the rest. */
            function colourRange(opt) {
                if (opt.lo != null) return [opt.lo, opt.hi];
                const vals = Object.keys(VALUES).map((n) => opt.get(VALUES[n])).filter((x) => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b);
                if (!vals.length) return [0, 1];
                return [vals[Math.floor(vals.length * 0.02)], vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.98))]];
            }
            function massColour(m) {
                return rampAt((Math.log10(m) - MASS_LO) / (MASS_HI - MASS_LO));
            }
            const DYN_SERIES = [
                { key: 'other', name: 'MW globular clusters', size: 9, ring: 'rgba(226,232,240,0.45)', width: 0.8, tags: false },
                { key: 'main', name: 'Full kick grid', size: 12, ring: '#8fb0f0', width: 2.6, tags: true },
                { key: 'extra', name: 'Additional clusters', size: 12, ring: '#f0858a', width: 2.6, tags: true }
            ];

            /* Pick a text position per labelled point that avoids other labels and markers,
               working in approximate plot pixels (the plot area is roughly 900 x 290). */
            function pickTextPositions(items, allDots) {
                const PW = 900, PH = 290, LH = 16, R = 8;
                const rng = FIGURES.find((f) => f.id === 'dynamical').fixedRanges;
                const px = (v) => (Math.log10(v) - rng.xaxis[0]) / (rng.xaxis[1] - rng.xaxis[0]) * PW;
                const py = (v) => (rng.yaxis[1] - Math.log10(v)) / (rng.yaxis[1] - rng.yaxis[0]) * PH;
                const dots = (allDots || items).map((it) => ({ x: px(it.x), y: py(it.y) }));
                const placed = [];
                const out = {};
                const spots = [
                    ['top center', (c, w) => ({ x: c.x - w / 2, y: c.y - R - LH })],
                    ['bottom center', (c, w) => ({ x: c.x - w / 2, y: c.y + R })],
                    ['middle right', (c) => ({ x: c.x + R + 2, y: c.y - LH / 2 })],
                    ['middle left', (c, w) => ({ x: c.x - R - 2 - w, y: c.y - LH / 2 })],
                    ['top right', (c) => ({ x: c.x + R * 0.6, y: c.y - R * 0.6 - LH })],
                    ['top left', (c, w) => ({ x: c.x - R * 0.6 - w, y: c.y - R * 0.6 - LH })],
                    ['bottom right', (c) => ({ x: c.x + R * 0.6, y: c.y + R * 0.6 })],
                    ['bottom left', (c, w) => ({ x: c.x - R * 0.6 - w, y: c.y + R * 0.6 })]
                ];
                const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
                    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
                items.forEach((it) => {
                    const c = { x: px(it.x), y: py(it.y) };
                    const w = it.name.length * 7.6 + 4;
                    let best = null;
                    spots.forEach(([pos, f]) => {
                        const o = f(c, w);
                        const rc = { x: o.x, y: o.y, w, h: LH };
                        let s = 0;
                        placed.forEach((q) => { s += overlap(rc, q) * 3; });
                        dots.forEach((d) => {
                            if (d.x > rc.x - 3 && d.x < rc.x + w + 3 && d.y > rc.y - 3 && d.y < rc.y + LH + 3 &&
                                !(d.x === c.x && d.y === c.y)) s += 120;
                        });
                        if (rc.x < 0 || rc.x + w > PW || rc.y < 0 || rc.y + LH > PH) s += 300;
                        if (!best || s < best.s) best = { s, pos, rc };
                    });
                    placed.push(best.rc);
                    out[it.name] = best.pos;
                });
                return out;
            }

            /* Dynamical-age figure: reuses the structure figure's histograms and per-cluster bins,
               but plots r_c/r_h,m against (assumed age)/t_rh, coloured by mass. */
            function buildDynamicalFigure(q) {
                const src = structureSource;
                const fig = JSON.parse(JSON.stringify(src));
                computeValues();
                const opt = colourOption();
                const [cLo, cHi] = colourRange(opt);
                const rows = new Map();
                [0, 2, 4].forEach((i) => rowsOf(src.data[i].customdata).forEach((row) => rows.set(row[0], row)));
                const bars = fig.data.slice(6);
                /* mass, concentration, r_c/r_h,m and v_esc histograms are recomputed from the regenerated data */
                Object.keys(DYN_HISTS).forEach((k) => {
                    const h = DYN_HISTS[k];
                    if (!bars[k]) return;
                    bars[k].x = h.x;
                    bars[k].y = h.y;
                    bars[k].width = h.width;
                });
                const namesIn = (key) => Object.keys(DYN).filter((n) => DYN[n].g === key).sort((a, b) => a.localeCompare(b));
                const scatter = [];
                const tagItems = [];
                DYN_SERIES.forEach((s) => {
                    if (!s.tags || !showTags) return;
                    namesIn(s.key)
                        .forEach((n) => tagItems.push({ name: n, x: ageGyr / DYN[n].trh, y: DYN[n].rc / DYN[n].rh }));
                });
                const allDots = Object.keys(DYN)
                    .map((n) => ({ name: n, x: ageGyr / DYN[n].trh, y: DYN[n].rc / DYN[n].rh }));
                const tagPos = tagItems.length ? pickTextPositions(tagItems, allDots) : {};
                DYN_SERIES.forEach((s) => {
                    const names = namesIn(s.key);
                    const raw = names.map((n) => { const v = opt.get(VALUES[n] || {}); return (typeof v === 'number' && isFinite(v)) ? v : null; });
                    const natural = names.map((n) => {
                        const v = VALUES[n] || {};
                        return v[opt.field];
                    });
                    const cd = names.map((n, k) => {
                        const row = rows.has(n) ? rows.get(n).slice() : [n, DYN[n].mass, '', -1, -1, -1, -1, -1, -1, -1, -1, ''];
                        row[1] = DYN[n].mass;
                        for (let j = 0; j < 4; j++) row[5 + j] = DYN[n].b[j];
                        row[row.length - 1] = DYN[n].url;
                        row[2] = raw[k] == null ? '#6b7280' : rampAt((raw[k] - cLo) / (cHi - cLo));
                        row.splice(row.length - 1, 0, DYN[n].trh, natural[k]);
                        return row;
                    });
                    const labelOthers = !s.tags && q && showTags && names.filter((n) => normName(n).includes(q)).length <= 3;
                    const withText = (s.tags && showTags) || labelOthers;
                    const base = {
                        type: 'scatter',
                        name: s.name,
                        showlegend: false,
                        mode: withText ? 'markers+text' : 'markers',
                        hovertemplate: '<b>%{customdata[0]}</b><br>t/t<sub>rh</sub> = %{x:.3g}<br>r<sub>c</sub>/r<sub>h,m</sub> = %{y:.3f}' +
                            '<br>t<sub>rh</sub> = %{customdata[11]:.3g} Gyr<br>mass = %{customdata[1]:,.0f} Msun' +
                            (opt.id === 'mass' ? '' : '<br>' + opt.label + ' = %{customdata[12]:.3g}') +
                            '<br><i>click to open on Baumgardt\'s GC database</i><extra></extra>',
                        textfont: { size: 13, color: s.tags ? s.ring : '#e2e8f0', family: AXIS_FONT },
                        cliponaxis: false
                    };
                    scatter.push(Object.assign({}, base, {
                        xaxis: 'x', yaxis: 'y',
                        x: names.map((n) => ageGyr / DYN[n].trh),
                        y: names.map((n) => DYN[n].rc / DYN[n].rh),
                        text: names,
                        textposition: names.map((n) => tagPos[n] || 'top center'),
                        customdata: cd,
                        marker: {
                            size: s.size,
                            symbol: 'circle',
                            color: raw.map((x) => (x == null ? cLo : x)),
                            opacity: raw.map((x) => (x == null ? 0.25 : 1)),
                            colorscale: MASS_SCALE,
                            cmin: cLo,
                            cmax: cHi,
                            showscale: false,
                            line: { color: s.ring, width: s.width }
                        }
                    }));
                    scatter.push(Object.assign({}, base, {
                        xaxis: 'x2', yaxis: 'y2', x: [], y: [], text: [], customdata: [], visible: false,
                        marker: { size: s.size, color: [], line: { color: s.ring, width: s.width } }
                    }));
                });
                fig.data = scatter.concat(bars);
                fig.layout.xaxis = Object.assign({}, fig.layout.xaxis, {
                    type: 'log', exponentformat: 'power', showexponent: 'all', dtick: 1,
                    title: { text: 't / t<sub>rh</sub>  (assumed cluster age \u00f7 half-mass relaxation time)' }
                });
                return fig;
            }

            const FIGURES = [
                {
                    id: 'residual',
                    label: 'Residual planes',
                    source: residualSource,
                    hasGrouping: true,
                    hasColorbar: false,
                    hasThreshold: false,
                    scatterCount: 22,
                    histIdx: [22, 23, 24, 25, 26, 27, 28, 29],
                    kpiLabel: 'Grouping',
                    planes: [
                        {
                            label: 'Puffiness vs \u03b4<sub>ML</sub>',
                            title: 'Puffiness vs mass-loss excess',
                            xaxis: 'x',
                            guideTitle: 'Puffiness vs mass-loss excess',
                            guideHtml:
                                '<p>This is a residual diagnostic, not a raw catalogue plot. Colour is the active grouping (K-Means, Hierarchical, DBSCAN, or dynamical class), not BH-likelihood.</p>' +
                                '<div class="axis-pair">' +
                                '<div class="axis-card"><div class="axis-kicker">X axis · log</div>' +
                                '<h3>Puffiness, r<sub>c</sub> / r<sub>h,m</sub></h3>' +
                                '<p>Core radius divided by half-mass radius. Larger values mean a puffy, low-density core; smaller values mean a compact core (toward core collapse). The axis is logarithmic, so equal steps are multiplicative.</p></div>' +
                                '<div class="axis-card"><div class="axis-kicker">Y axis · dex</div>' +
                                '<h3>Mass-loss excess, \u03b4<sub>ML</sub></h3>' +
                                '<p>Log residual of mass loss relative to a fitted scaling. The unit is dex: 0 sits on the relation, +1 is ten times more mass lost than predicted, −1 is ten times less. Read vertical offset as “how much extra (or missing) mass loss after the fit”. </p></div>' +
                                '</div>' +
                                '<p>Clusters that retained a BH population tend to stay puffier at a given mass-loss residual; core-collapsed systems sit toward the left. Compare groups by whether they occupy different parts of this plane, not by a single colour meaning “more BHs”.</p>'
                        },
                        {
                            label: '\u03b4<sub>ML</sub> vs \u03b5<sub>v</sub>',
                            title: 'Mass-loss excess vs vesc FP residual',
                            xaxis: 'x2',
                            guideTitle: 'Mass-loss excess vs vesc fundamental-plane residual',
                            guideHtml:
                                '<p>Both axes are residuals in dex, so this plane asks whether mass-loss anomalies track escape-velocity anomalies. Colour is still the clustering assignment, not BH-likelihood.</p>' +
                                '<div class="axis-pair">' +
                                '<div class="axis-card"><div class="axis-kicker">X axis · dex</div>' +
                                '<h3>vesc FP residual, \u03b5<sub>v</sub></h3>' +
                                '<p>Log residual of present-day escape velocity from a fundamental-plane fit. 0 is on the plane; positive means the cluster is a faster-escaping (more tightly bound) outlier than the plane predicts, negative the opposite. Dex again means a factor of ten per unit.</p></div>' +
                                '<div class="axis-card"><div class="axis-kicker">Y axis · dex</div>' +
                                '<h3>Mass-loss excess, \u03b4<sub>ML</sub></h3>' +
                                '<p>The same mass-loss residual as the other residual plane. Using it on both planes lets you see whether a group that is an outlier in puffiness is also an outlier in the vesc fundamental plane.</p></div>' +
                                '</div>' +
                                '<p>A trend along this plane means mass-loss and binding-energy residuals are coupled. A group that sits off the cloud in \u03b5<sub>v</sub> but not in \u03b4<sub>ML</sub> (or vice versa) is structurally distinct in only one residual family.</p>'
                        }
                    ],
                    inspectorEmpty: 'Hover a globular cluster on the focused residual plane. Click selects a cluster; click it again to open its Baumgardt catalogue entry.'
                },
                {
                    id: 'structure',
                    label: 'Structure & kinematics',
                    source: structureSource,
                    hasGrouping: false,
                    hasColorbar: true,
                    hasThreshold: true,
                    scatterCount: 6,
                    histIdx: [6, 7, 8, 9, 10, 11, 12, 13],
                    kpiLabel: 'Colour',
                    kpiValue: 'BH likelihood',
                    planes: [
                        {
                            label: 'Puffiness vs c',
                            title: 'Core puffiness vs concentration',
                            xaxis: 'x',
                            guideTitle: 'Core puffiness vs concentration',
                            guideHtml:
                                '<p>Present-day structure, coloured by BH-likelihood score (blue low \u2192 red high). Diamonds are already modelled; stars are future targets. There is no clustering group in this figure.</p>' +
                                '<div class="axis-pair">' +
                                '<div class="axis-card"><div class="axis-kicker">X axis</div>' +
                                '<h3>Concentration, c</h3>' +
                                '<p>King concentration, c ≈ log(r<sub>t</sub> / r<sub>c</sub>). Larger c means the tidal radius is much larger than the core — a more centrally concentrated cluster. The dashed line at <strong>c = 2.5</strong> is the conventional core-collapse threshold: points to the right are in the collapsed regime.</p></div>' +
                                '<div class="axis-card"><div class="axis-kicker">Y axis · log</div>' +
                                '<h3>Puffiness, r<sub>c</sub> / r<sub>h,m</sub></h3>' +
                                '<p>Core radius over half-mass radius. High: extended core. Low: compact core. Core-collapsed clusters therefore sit toward the <em>lower right</em> (high c, small puffiness). Logarithmic, so vertical distance is a factor in core size, not a linear gap.</p></div>' +
                                '</div>' +
                                '<p>BH-favourable clusters often remain puffier (higher on this plot) and left of the collapse line. Colour is independent of symbol: a red diamond is a modelled cluster with high BH-likelihood, not a group label.</p>'
                        },
                        {
                            label: 'vesc vs mass',
                            title: 'Present-day escape velocity vs mass',
                            xaxis: 'x2',
                            guideTitle: 'Present-day escape velocity vs mass',
                            guideHtml:
                                '<p>Present-day kinematics against mass, still coloured by BH-likelihood. Both axes are logarithmic. Diamonds = already modelled; stars = future targets.</p>' +
                                '<div class="axis-pair">' +
                                '<div class="axis-card"><div class="axis-kicker">X axis · log</div>' +
                                '<h3>Mass (M<sub>☉</sub>)</h3>' +
                                '<p>Present-day cluster mass. Equal steps are factors of ten. The high-mass end is where a retained BH subsystem is energetically easier to hide in a deep potential.</p></div>' +
                                '<div class="axis-card"><div class="axis-kicker">Y axis · log</div>' +
                                '<h3>v<sub>esc</sub> (km s<sup>−1</sup>)</h3>' +
                                '<p>Present-day central escape speed. Higher v<sub>esc</sub> makes it harder to eject black holes. A cluster above the mean mass–v<sub>esc</sub> locus is more tightly bound than its mass alone would suggest.</p></div>' +
                                '</div>' +
                                '<p>High BH-likelihood (redder) typically prefers the upper-right: massive and high escape speed. Colour still encodes the likelihood score, not a discrete class.</p>'
                        }
                    ],
                    inspectorEmpty: 'Hover a globular cluster on the focused plane. Colour encodes BH-likelihood score. Click selects a cluster; click it again to open its Baumgardt catalogue entry.'
                },
                {
                    id: 'dynamical',
                    label: 'Dynamical age',
                    source: structureSource,
                    build: buildDynamicalFigure,
                    hasGrouping: false,
                    hasColorbar: true,
                    hasThreshold: true,
                    hasAge: true,
                    hasTags: true,
                    threshold: { x: 1, text: 't = t<sub>rh</sub>' },
                    hasColourBy: true,
                    colorbar: () => {
                        const opt = colourOption();
                        const [lo, hi] = colourRange(opt);
                        let tv = opt.tickvals, tt = opt.ticktext;
                        if (opt.ticks) {
                            const keep = opt.ticks.filter((x) => x[0] >= lo && x[0] <= hi);
                            tv = keep.map((x) => x[0]);
                            tt = keep.map((x) => x[1]);
                        }
                        return { title: opt.title, tickvals: tv, ticktext: tt };
                    },
                    fixedRanges: {
                        xaxis: [Math.log10(0.02), Math.log10(600)],
                        yaxis: [Math.log10(0.007), Math.log10(1)]
                    },
                    scatterCount: 6,
                    histIdx: [6, 7, 8, 9, 10, 11, 12, 13],
                    kpiLabel: 'Colour',
                    kpiValue: 'Mass',
                    kpiValueFn: () => colourOption().label,
                    planes: [
                        {
                            label: 'Puffiness vs t/t<sub>rh</sub>',
                            title: 'How dynamically old are Milky Way globular clusters?',
                            xaxis: 'x',
                            guideTitle: 'Puffiness vs age in relaxation times',
                            guideHtml:
                                '<p>Core-to-half-mass radius ratio against assumed age in half-mass relaxation times, coloured by mass by default (switch with <em>Colour by</em>: concentration, escape velocity, [Fe/H], BH likelihood or BH candidate score; [Fe/H] and the candidate score are binned, and clusters without a value are shown faded). Ringed clusters are those in the black hole natal kick study: blue = full kick grid, red = additional clusters. Use the age slider to slide every cluster along the x axis; the name-tag toggle hides labels but keeps the rings.</p>' +
                                '<div class="axis-pair">' +
                                '<div class="axis-card"><div class="axis-kicker">X axis \u00b7 log</div>' +
                                '<h3>t / t<sub>rh</sub></h3>' +
                                '<p>The one assumed age divided by each cluster\u2019s present-day half-mass relaxation time. Right of the dashed line (t = t<sub>rh</sub>) a cluster has had time to relax at least once. True ages vary by ~0.1 dex but t<sub>rh</sub> by ~2 dex, so the spread is dominated by t<sub>rh</sub>.</p></div>' +
                                '<div class="axis-card"><div class="axis-kicker">Y axis \u00b7 log</div>' +
                                '<h3>Puffiness, r<sub>c</sub> / r<sub>h,m</sub></h3>' +
                                '<p>Core radius over the 3D half-mass radius. Small values are centrally concentrated (collapsed-core-like); large values are puffy.</p></div>' +
                                '</div>' +
                                '<p>Data: this plot (mass, r<sub>c</sub>, r<sub>h,m</sub>, t<sub>rh</sub>, v<sub>esc</sub>, concentration and the matching histograms) uses the updated Baumgardt et al. <em>newdata</em> tables, 171 clusters, and the catalogue links open the same pages. [Fe/H] and the other histograms (BH scores, age, [Fe/H]) are still those of the original figure. The Residual and Structure plots use the earlier tables.</p>'
                        }
                    ],
                    inspectorEmpty: 'Hover a globular cluster. Colour follows the selected Colour by variable. Click selects a cluster; click it again to open its Baumgardt catalogue entry.'
                }
            ];

            /* Dynamical age is the default (first) plot */
            FIGURES.sort((a, b) => (b.id === 'dynamical') - (a.id === 'dynamical'));
            let figureIndex = Math.max(0, FIGURES.findIndex((f) => '#' + f.id === location.hash));
            let activeIndex = 0;
            let planeIndex = 0;
            let lastCluster = null;
            let isolatedCluster = null;
            let selectedCluster = null;
            let viewBusy = false;
            let lockedScatterRanges = null;
            let lockedScatterKey = '';
            let stackedMode = false;


            function extractScores() {
                computeValues();
                const out = {};
                Object.keys(VALUES).forEach((k) => {
                    out[k] = { bhl: VALUES[k].bhl, bhc: VALUES[k].bhc };
                });
                return out;
            }

            function init(opts) {
                if (opts && typeof opts.onSelect === 'function') onSelectCb = opts.onSelect;
                if (initialized) {
                    resize();
                    return;
                }
                plotEl = document.getElementById('gc-plot');
                if (!plotEl || typeof Plotly === 'undefined') {
                    if (plotEl) plotEl.textContent = 'Plotly or figure data failed to load.';
                    return;
                }
                initialized = true;
                stackedMode = isStacked();
            figureEl = document.getElementById('figure-switch');
            switchEl = document.getElementById('group-switch');
            planeEl = document.getElementById('plane-switch');
            groupingCluster = document.getElementById('grouping-cluster');
            kpiGroupLabel = document.getElementById('kpi-group-label');
            axisGuideHeading = document.getElementById('axis-guide-heading');
            axisGuideBody = document.getElementById('axis-guide-body');
            searchInput = document.getElementById('cluster-search');
            searchStatus = document.getElementById('search-status');
            searchNameList = document.getElementById('cluster-name-list');

            FIGURES.forEach((def, i) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'category-btn' + (i === 0 ? ' active' : '');
                btn.textContent = def.label;
                btn.setAttribute('role', 'tab');
                btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
                btn.addEventListener('click', () => setFigure(i));
                figureEl.appendChild(btn);
            });

            groupings.forEach((g, i) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'category-btn' + (i === 0 ? ' active' : '');
                btn.textContent = g.label;
                btn.setAttribute('role', 'tab');
                btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
                btn.addEventListener('click', () => setGrouping(i));
                switchEl.appendChild(btn);
            });

            const colourSelect = document.getElementById('colour-select');
            COLOUR_OPTIONS.forEach((o) => {
                const opt = document.createElement('option');
                opt.value = o.id;
                opt.textContent = o.label;
                colourSelect.appendChild(opt);
            });
            colourSelect.value = colourBy;
            colourSelect.addEventListener('change', () => {
                colourBy = colourSelect.value;
                rebuildPlot();
            });
            const histBtn = document.getElementById('hist-btn');
            histBtn.addEventListener('click', () => {
                showHists = !showHists;
                histBtn.classList.toggle('active', showHists);
                histBtn.textContent = showHists ? 'Hide' : 'Show';
                histBtn.setAttribute('aria-pressed', showHists ? 'true' : 'false');
                plotEl.classList.toggle('no-hists', !showHists);
                rebuildPlot({ fresh: true }).then(function () { Plotly.Plots.resize(plotEl); });
            });
            plotEl.classList.add('no-hists');
            const ageSlider = document.getElementById('age-slider');
            const tagsBtn = document.getElementById('tags-btn');
            let ageDebounce = null;
            ageSlider.addEventListener('input', () => {
                ageGyr = +ageSlider.value;
                document.getElementById('age-val').textContent = ageGyr + ' Gyr';
                clearTimeout(ageDebounce);
                ageDebounce = setTimeout(() => rebuildPlot(), 40);
            });
            tagsBtn.addEventListener('click', () => {
                showTags = !showTags;
                tagsBtn.classList.toggle('active', showTags);
                tagsBtn.setAttribute('aria-pressed', showTags ? 'true' : 'false');
                rebuildPlot();
            });

            renderPlaneSwitch();
            updateFigureChrome();

            fillClusterNames();
            bindClusterSearch();
            rebuildPlot({ fresh: true }).then(function () {
                Plotly.Plots.resize(plotEl);
            });

            if (typeof ResizeObserver !== 'undefined') {
                const plotCard = plotEl.closest('.gce-card');
                if (plotCard) {
                    new ResizeObserver(() => {
                        if (plotEl && plotEl.data && plotEl._fullLayout) {
                            Plotly.Plots.resize(plotEl);
                        }
                    }).observe(plotCard);
                }
            }

            document.addEventListener('keydown', (evt) => {
                if (evt.key === 'Escape' && selectedCluster && document.activeElement !== searchInput) {
                    selectedCluster = null;
                    rebuildPlot();
                }
            });

            window.addEventListener('resize', () => {
                if (!plotEl || !plotEl.data || !plotEl._fullLayout) return;
                const nextStacked = isStacked();
                if (nextStacked !== stackedMode) {
                    stackedMode = nextStacked;
                    rebuildPlot();
                    return;
                }
                Plotly.Plots.resize(plotEl);
            });


            }

            function resize() {
                if (initialized && plotEl && plotEl.data && plotEl._fullLayout && typeof Plotly !== 'undefined') {
                    Plotly.Plots.resize(plotEl);
                }
            }

            function setSearch(q) {
                if (!initialized || !searchInput) return;
                searchInput.value = q || '';
                searchInput.dispatchEvent(new Event('input'));
            }

            function currentFigure() {
                return FIGURES[figureIndex];
            }

            function currentPlanes() {
                return currentFigure().planes;
            }

            function scatterIdx() {
                return Array.from({ length: currentFigure().scatterCount }, (_, i) => i);
            }

            function isStacked() {
                return window.innerWidth < 960;
            }

            function scatterDomain(stacked) {
                const right = currentFigure().hasColorbar && !stacked ? 0.88 : 0.94;
                if (!showHists) return stacked ? { x: [0.0, 1.0], y: [0.0, 1.0] } : { x: [0.06, right], y: [0.0, 1.0] };
                return stacked
                    ? { x: [0.0, 1.0], y: [0.55, 1.0] }
                    : { x: [0.06, right], y: [0.50, 1.0] };
            }

            function histBox(stacked) {
                if (stacked) {
                    return { x0: 0.0, x1: 1.0, y0: 0.0, y1: 0.48, cols: 2, rows: 4, colGap: 0.05, rowGap: 0.065 };
                }
                return { x0: 0.0, x1: 1.0, y0: 0.02, y1: 0.37, cols: 4, rows: 2, colGap: 0.032, rowGap: 0.1 };
            }

            function histCell(i, stacked) {
                const box = histBox(stacked);
                const col = i % box.cols;
                const row = Math.floor(i / box.cols);
                const colW = (box.x1 - box.x0 - (box.cols - 1) * box.colGap) / box.cols;
                const rowH = (box.y1 - box.y0 - (box.rows - 1) * box.rowGap) / box.rows;
                const x0 = box.x0 + col * (colW + box.colGap);
                const y1 = box.y1 - row * (rowH + box.rowGap);
                return { x: [x0, x0 + colW], y: [y1 - rowH, y1], xMid: x0 + colW / 2, yTop: y1 };
            }

            function scatterVisibility() {
                const def = currentFigure();
                if (def.hasGrouping) {
                    return groupings[activeIndex].visible.map((v, i) => !!(v && (i % 2 === planeIndex)));
                }
                return Array.from({ length: def.scatterCount }, (_, i) => i % 2 === planeIndex);
            }

            function applyScatterVisibility(data) {
                const vis = scatterVisibility();
                vis.forEach((v, i) => { data[i].visible = v; });
            }

            function applyColorbar(data, plane) {
                const def = currentFigure();
                const xaxis = currentPlanes()[plane].xaxis;
                data.forEach((t) => {
                    if (!t.marker) return;
                    const isMain = t.name === 'MW globular clusters';
                    t.marker.showscale = !!(def.hasColorbar && isMain && t.xaxis === xaxis);
                    if (t.marker.showscale) {
                        const cb = typeof def.colorbar === 'function' ? def.colorbar() : (def.colorbar || {});
                        const scat = scatterDomain(stackedMode);
                        t.marker.colorbar = {
                            tickvals: cb.tickvals,
                            ticktext: cb.ticktext,
                            title: {
                                text: cb.title || 'BH likelihood<br>score',
                                font: { color: '#e2e8f0', family: AXIS_FONT, size: 12 }
                            },
                            tickfont: { color: '#94a3b8', family: AXIS_FONT, size: 11 },
                            outlinewidth: 0,
                            thickness: 12,
                            ticklen: 0,
                            xpad: 12,
                            bgcolor: 'rgba(0,0,0,0)',
                            lenmode: 'fraction',
                            len: scat.y[1] - scat.y[0],
                            y: scat.y[0],
                            yanchor: 'bottom'
                        };
                    }
                });
            }

            function thresholdShape() {
                const tx = (currentFigure().threshold || { x: 2.5 }).x;
                return {
                    type: 'line',
                    x0: tx,
                    x1: tx,
                    xref: 'x',
                    y0: 0,
                    y1: 1,
                    yref: 'y domain',
                    line: { color: GREY, dash: 'dash', width: 1 }
                };
            }

            function prepareFigure(q) {
                const def = currentFigure();
                const fig = def.build ? def.build(q) : JSON.parse(JSON.stringify(def.source));
                applyDarkLayout(fig.layout);
                applyScatterVisibility(fig.data);
                applyColorbar(fig.data, planeIndex);
                applyGeometry(fig.layout, planeIndex, stackedMode);
                if (!showHists) def.histIdx.forEach((i) => { if (fig.data[i]) fig.data[i].visible = false; });
                return fig;
            }

            function paddedAxisRange(vals, axis) {
                const isLog = !!(axis && axis.type === 'log');
                let nums = vals.filter(function (v) {
                    return typeof v === 'number' && isFinite(v) && (!isLog || v > 0);
                });
                if (!nums.length) return null;
                let min = Math.min.apply(null, nums);
                let max = Math.max.apply(null, nums);
                if (isLog) {
                    let logMin = Math.log10(min);
                    let logMax = Math.log10(max);
                    if (logMin === logMax) {
                        logMin -= 0.3;
                        logMax += 0.3;
                    } else {
                        const pad = (logMax - logMin) * 0.06;
                        logMin -= pad;
                        logMax += pad;
                    }
                    return [logMin, logMax];
                }
                if (min === max) {
                    const d = Math.abs(min) * 0.05 || 0.1;
                    min -= d;
                    max += d;
                } else {
                    const pad = (max - min) * 0.06;
                    min -= pad;
                    max += pad;
                }
                return [min, max];
            }

            /* Freeze scatter axes to the full-sample view so Find cluster does not auto-zoom. */
            function measureScatterRanges(data, layout) {
                const buckets = {
                    xaxis: [],
                    yaxis: [],
                    xaxis2: [],
                    yaxis2: []
                };
                const def = currentFigure();
                for (let ti = 0; ti < def.scatterCount; ti++) {
                    const t = data[ti];
                    if (!t || t.visible === false || t.visible === 'legendonly') continue;
                    const plane1 = ti % 2 === 1 || t.xaxis === 'x2';
                    const xKey = plane1 ? 'xaxis2' : 'xaxis';
                    const yKey = plane1 ? 'yaxis2' : 'yaxis';
                    const xs = decodeArray(t.x);
                    const ys = decodeArray(t.y);
                    const n = Math.min(xs.length, ys.length);
                    for (let i = 0; i < n; i++) {
                        if (typeof xs[i] === 'number' && isFinite(xs[i])) buckets[xKey].push(xs[i]);
                        if (typeof ys[i] === 'number' && isFinite(ys[i])) buckets[yKey].push(ys[i]);
                    }
                }
                return {
                    xaxis: paddedAxisRange(buckets.xaxis, layout.xaxis),
                    yaxis: paddedAxisRange(buckets.yaxis, layout.yaxis),
                    xaxis2: paddedAxisRange(buckets.xaxis2, layout.xaxis2),
                    yaxis2: paddedAxisRange(buckets.yaxis2, layout.yaxis2)
                };
            }

            function applyScatterRanges(layout, ranges) {
                ['xaxis', 'yaxis', 'xaxis2', 'yaxis2'].forEach(function (key) {
                    if (!layout[key] || !ranges[key]) return;
                    layout[key].range = ranges[key].slice();
                    layout[key].autorange = false;
                });
            }

            function scatterRangeKey() {
                return [figureIndex, planeIndex, activeIndex, stackedMode ? 1 : 0].join(':');
            }

            function captureScatterRangesFromPlot() {
                const fl = plotEl._fullLayout;
                if (!fl) return null;
                const ranges = {};
                let any = false;
                ['xaxis', 'yaxis', 'xaxis2', 'yaxis2'].forEach(function (key) {
                    const ax = fl[key];
                    if (ax && ax.range && ax.range.length === 2 &&
                        isFinite(ax.range[0]) && isFinite(ax.range[1])) {
                        ranges[key] = [ax.range[0], ax.range[1]];
                        any = true;
                    }
                });
                return any ? ranges : null;
            }

            function applyDarkLayout(layout) {
                delete layout.width;
                delete layout.height;
                delete layout.template;
                layout.autosize = true;
                layout.updatemenus = [];
                layout.showlegend = false;
                layout.title = { text: '' };
                layout.margin = {
                    t: 14,
                    r: currentFigure().hasColorbar ? 78 : 12,
                    b: showHists ? 36 : 56,
                    l: 54,
                    pad: 0
                };
                layout.paper_bgcolor = 'rgba(0,0,0,0)';
                layout.plot_bgcolor = 'rgba(2, 6, 23, 0.28)';
                layout.font = { color: '#e2e8f0', size: 11, family: AXIS_FONT };
                layout.hoverlabel = {
                    bgcolor: '#0f172a',
                    bordercolor: '#38bdf8',
                    font: { color: '#e2e8f0', family: AXIS_FONT, size: 12 }
                };
                layout.hovermode = 'closest';

                Object.keys(layout).forEach((key) => {
                    if (!/^xaxis/.test(key) && !/^yaxis/.test(key)) return;
                    restyleAxis(layout[key]);
                });
            }

            function applyGeometry(layout, plane, stacked) {
                const scatter = scatterDomain(stacked);
                const activeX = plane === 0 ? 'xaxis' : 'xaxis2';
                const activeY = plane === 0 ? 'yaxis' : 'yaxis2';
                const idleX = plane === 0 ? 'xaxis2' : 'xaxis';
                const idleY = plane === 0 ? 'yaxis2' : 'yaxis';

                layout[activeX].domain = scatter.x;
                layout[activeY].domain = scatter.y;
                layout[activeX].visible = true;
                layout[activeY].visible = true;
                layout[idleX].visible = false;
                layout[idleY].visible = false;
                layout[idleX].domain = [0, 0.01];
                layout[idleY].domain = [0, 0.01];

                for (let i = 0; i < 8; i++) {
                    const cell = histCell(i, stacked);
                    const n = i + 3;
                    const xKey = 'xaxis' + n;
                    const yKey = 'yaxis' + n;
                    layout[xKey].domain = showHists ? cell.x : [0, 0.01];
                    layout[yKey].domain = showHists ? cell.y : [0, 0.01];
                    layout[xKey].title = { text: '' };
                    layout[yKey].title = { text: '' };
                    layout[xKey].visible = showHists;
                    layout[yKey].visible = showHists;
                }

                layout.annotations = buildAnnotations(plane, stacked);
                layout.shapes = currentFigure().hasThreshold && plane === 0 ? [thresholdShape()] : [];
                layout.margin.r = currentFigure().hasColorbar ? 78 : 12;
            }

            function geometryPatch(plane, stacked) {
                const scatter = scatterDomain(stacked);
                const patch = {
                    'xaxis.domain': plane === 0 ? scatter.x : [0, 0.01],
                    'yaxis.domain': plane === 0 ? scatter.y : [0, 0.01],
                    'xaxis.visible': plane === 0,
                    'yaxis.visible': plane === 0,
                    'xaxis2.domain': plane === 1 ? scatter.x : [0, 0.01],
                    'yaxis2.domain': plane === 1 ? scatter.y : [0, 0.01],
                    'xaxis2.visible': plane === 1,
                    'yaxis2.visible': plane === 1,
                    'margin.r': currentFigure().hasColorbar ? 78 : 12,
                    annotations: buildAnnotations(plane, stacked),
                    shapes: currentFigure().hasThreshold && plane === 0 ? [thresholdShape()] : []
                };
                for (let i = 0; i < 8; i++) {
                    const cell = histCell(i, stacked);
                    const n = i + 3;
                    patch['xaxis' + n + '.domain'] = cell.x;
                    patch['yaxis' + n + '.domain'] = cell.y;
                }
                return patch;
            }

            function buildAnnotations(plane, stacked) {
                const scatter = scatterDomain(stacked);
                const anns = [];
                if (showHists) HIST_TITLES.forEach((title, i) => {
                    const cell = histCell(i, stacked);
                    anns.push({
                        text: title,
                        x: cell.xMid,
                        y: cell.yTop,
                        xref: 'paper',
                        yref: 'paper',
                        xanchor: 'center',
                        yanchor: 'bottom',
                        showarrow: false,
                        font: { size: 12, color: '#cbd5e1', family: AXIS_FONT }
                    });
                });
                if (currentFigure().hasThreshold && plane === 0) {
                    const th = currentFigure().threshold || { x: 2.5, text: 'core-collapse threshold (c=2.5)' };
                    anns.push({
                        text: th.text,
                        x: th.x,
                        y: 1,
                        xref: 'x',
                        yref: 'y domain',
                        xanchor: 'left',
                        yanchor: 'top',
                        showarrow: false,
                        font: { size: 11, color: '#94a3b8', family: AXIS_FONT }
                    });
                }
                return anns;
            }

            /* r_c -> r<sub>c</sub>, \u03b4_ML -> \u03b4<sub>ML</sub>, etc. so axis titles match the rest of the page */
            function prettyTitle(s) {
                return s.replace(/r_h,m/g, 'r<sub>h,m</sub>').replace(/([A-Za-z\u03b4\u03b5])_([A-Za-z]+)/g, '$1<sub>$2</sub>');
            }

            function restyleAxis(ax) {
                if (!ax || typeof ax !== 'object') return;
                ax.gridcolor = 'rgba(148, 163, 184, 0.14)';
                ax.zerolinecolor = 'rgba(148, 163, 184, 0.22)';
                ax.linecolor = 'rgba(148, 163, 184, 0.3)';
                ax.tickfont = Object.assign({}, ax.tickfont, { color: '#94a3b8', family: AXIS_FONT, size: 11 });
                ax.automargin = false;
                if (ax.title && typeof ax.title === 'object') {
                    ax.title.font = Object.assign({}, ax.title.font, {
                        color: '#cbd5e1',
                        family: AXIS_FONT,
                        size: 13
                    });
                    if (typeof ax.title.text === 'string') ax.title.text = prettyTitle(ax.title.text);
                }
            }

            function greyHistograms() {
                if (!plotEl.data || !showHists) return;
                const colorArrays = HIST_NBINS.map((n) => new Array(n).fill(GREY));
                Plotly.restyle(plotEl, { 'marker.color': colorArrays }, currentFigure().histIdx);
            }

            function bindPlotEvents() {
                if (typeof plotEl.removeAllListeners === 'function') {
                    plotEl.removeAllListeners('plotly_hover');
                    plotEl.removeAllListeners('plotly_unhover');
                    plotEl.removeAllListeners('plotly_click');
                }

                plotEl.on('plotly_hover', function (evt) {
                    const pt = evt.points && evt.points[0];
                    if (!pt || !pt.customdata) return;
                    highlightHistograms(pt.customdata);
                    plotEl.style.cursor = 'pointer';
                    lastCluster = clusterFromCustomdata(pt.customdata, pt.fullData && pt.fullData.name);
                    renderInspector(lastCluster);
                    updateKpis(lastCluster);
                });

                plotEl.on('plotly_unhover', function () {
                    plotEl.style.cursor = '';
                    try {
                        const focus = focusCluster();
                        if (focus && focus.cd) {
                            highlightHistograms(focus.cd);
                            lastCluster = focus;
                            renderInspector(focus);
                            updateKpis(focus);
                        } else {
                            greyHistograms();
                        }
                    } catch (err) { /* plot may be mid-rebuild */ }
                });

                plotEl.on('plotly_click', function (evt) {
                    const pt = evt.points && evt.points[0];
                    if (!pt || !pt.customdata) return;
                    const cd = pt.customdata;
                    const cluster = clusterFromCustomdata(cd, pt.fullData && pt.fullData.name);
                    cluster.cd = cd;
                    if (selectedCluster && selectedCluster.name === cluster.name) {
                        /* second click on the selected cluster: open the catalogue */
                        const url = cd[cd.length - 1];
                        if (url) window.open(url, '_blank');
                        return;
                    }
                    /* first click: select */
                    selectedCluster = cluster;
                    lastCluster = cluster;
                    renderInspector(cluster);
                if (cluster && onSelectCb) onSelectCb(cluster.name);
                    updateKpis(cluster);
                    highlightHistograms(cd);
                    rebuildPlot();
                });
            }

            function focusCluster() {
                return isolatedCluster || selectedCluster;
            }

            /* Keep the selected cluster visibly larger across rebuilds (search, age slider, plane switch). */
            function applySelection(data) {
                if (!selectedCluster) return;
                const vis = scatterVisibility();
                for (let ti = 0; ti < currentFigure().scatterCount; ti++) {
                    if (!vis[ti] || !data[ti]) continue;
                    const rows = rowsOf(data[ti].customdata);
                    const idx = rows.findIndex((row) => row && row[0] === selectedCluster.name);
                    if (idx < 0) continue;
                    const size = data[ti].marker && data[ti].marker.size;
                    const base = Array.isArray(size) ? size[idx] : (typeof size === 'number' ? size : 9);
                    data[ti].selectedpoints = [idx];
                    data[ti].selected = { marker: { size: base + 8 } };
                    data[ti].unselected = { marker: { opacity: 1 } };
                }
            }

            function highlightHistograms(cd) {
                if (!plotEl.data || !cd || !showHists) return;
                const pointColor = cd[2];
                const colorArrays = HIST_NBINS.map(function (n, i) {
                    const arr = new Array(n).fill(GREY);
                    const b = parseInt(cd[3 + i], 10);
                    if (!isNaN(b) && b >= 0 && b < n) arr[b] = pointColor;
                    return arr;
                });
                Plotly.restyle(plotEl, { 'marker.color': colorArrays }, currentFigure().histIdx);
            }

            function normName(value) {
                return String(value || '').toLowerCase().replace(/[\s_\-]/g, '');
            }

            function rowsOf(cd) {
                if (!cd) return [];
                if (Array.isArray(cd)) return cd;
                if (typeof cd.length === 'number') {
                    const out = [];
                    for (let i = 0; i < cd.length; i++) out.push(cd[i]);
                    return out;
                }
                return [];
            }

            /* Plotly exports often store x/y/marker.color as {dtype,bdata} base64 blobs. */
            function decodeArray(arr) {
                if (arr == null) return [];
                if (Array.isArray(arr)) return arr.slice();
                if (typeof arr === 'object' && arr.bdata != null && arr.dtype) {
                    const bin = atob(arr.bdata);
                    const bytes = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                    const buf = bytes.buffer;
                    let typed;
                    switch (arr.dtype) {
                        case 'f8': typed = new Float64Array(buf); break;
                        case 'f4': typed = new Float32Array(buf); break;
                        case 'i4': typed = new Int32Array(buf); break;
                        case 'u4': typed = new Uint32Array(buf); break;
                        case 'i2': typed = new Int16Array(buf); break;
                        case 'u2': typed = new Uint16Array(buf); break;
                        case 'i1': typed = new Int8Array(buf); break;
                        case 'u1': typed = new Uint8Array(buf); break;
                        default: return [];
                    }
                    return Array.from(typed);
                }
                if (typeof arr.length === 'number') {
                    const out = new Array(arr.length);
                    for (let i = 0; i < arr.length; i++) out[i] = arr[i];
                    return out;
                }
                return [];
            }

            function takeArr(arr, keep) {
                if (!arr) return arr;
                return keep.map(function (i) { return arr[i]; });
            }

            function searchQuery() {
                return searchInput ? normName(searchInput.value) : '';
            }

            function filterScatterTraces(data, q) {
                isolatedCluster = null;
                const def = currentFigure();
                const vis = scatterVisibility();
                const names = new Set();
                let singleCd = null;
                let singleSeries = '';

                for (let ti = 0; ti < def.scatterCount; ti++) {
                    const t = data[ti];
                    if (!t) continue;
                    const x = decodeArray(t.x);
                    const y = decodeArray(t.y);
                    const cd = rowsOf(t.customdata);
                    const text = t.text != null ? decodeArray(t.text) : null;
                    const hovertext = t.hovertext != null ? decodeArray(t.hovertext) : null;
                    const marker = t.marker || (t.marker = {});
                    const markerColorArr = (typeof marker.color !== 'string' && marker.color != null)
                        ? decodeArray(marker.color)
                        : null;
                    const markerSizeArr = Array.isArray(marker.size) ? decodeArray(marker.size) : null;
                    const markerOpacityArr = Array.isArray(marker.opacity) ? decodeArray(marker.opacity) : null;

                    const keep = [];
                    const n = Math.max(cd.length, x.length, y.length);
                    if (!q) {
                        for (let pi = 0; pi < n; pi++) keep.push(pi);
                    } else {
                        for (let pi = 0; pi < n; pi++) {
                            const row = cd[pi];
                            const name = row && row[0] != null ? String(row[0]) : '';
                            if (name && normName(name).includes(q)) keep.push(pi);
                        }
                    }

                    t.x = takeArr(x, keep);
                    t.y = takeArr(y, keep);
                    t.customdata = takeArr(cd, keep);
                    if (text) t.text = takeArr(text, keep);
                    if (hovertext) t.hovertext = takeArr(hovertext, keep);
                    if (markerColorArr) marker.color = takeArr(markerColorArr, keep);
                    if (markerSizeArr) {
                        marker.size = takeArr(markerSizeArr, keep);
                    } else if (typeof marker.size === 'number' && q && keep.length && keep.length <= 3) {
                        marker.size = Math.max(marker.size, 14);
                    }
                    if (markerOpacityArr) marker.opacity = takeArr(markerOpacityArr, keep);

                    t.visible = !!vis[ti];
                    marker.showscale = !!(def.hasColorbar && t.name === 'MW globular clusters' && vis[ti]);

                    if (vis[ti]) {
                        keep.forEach(function (pi) {
                            const row = cd[pi];
                            if (!row || !row[0]) return;
                            names.add(String(row[0]));
                            singleCd = row;
                            singleSeries = t.name || '';
                        });
                    }
                }

                if (q && names.size === 1 && singleCd) {
                    isolatedCluster = clusterFromCustomdata(singleCd, singleSeries);
                    isolatedCluster.cd = singleCd;
                }
                return names.size;
            }

            function setSearchStatus(q, n) {
                if (!searchStatus) return;
                searchStatus.classList.toggle('is-empty', !!(q && n === 0));
                if (!q) searchStatus.textContent = '';
                else if (n === 0) searchStatus.textContent = 'No match — clear to restore';
                else if (n === 1 && isolatedCluster) searchStatus.textContent = 'Showing ' + isolatedCluster.name + ' only';
                else searchStatus.textContent = 'Showing ' + n + ' matches';
            }

            function finishSearchChrome() {
                const focus = focusCluster();
                if (focus) {
                    lastCluster = focus;
                    highlightHistograms(focus.cd);
                    renderInspector(focus);
                    updateKpis(focus);
                } else {
                    lastCluster = null;
                    greyHistograms();
                    renderInspector(null);
                    updateKpis(null);
                }
                refreshChrome();
            }

            function rebuildPlot(opts) {
                opts = opts || {};
                if (viewBusy) {
                    rebuildPlot._pending = opts;
                    return Promise.resolve();
                }
                viewBusy = true;
                rebuildPlot._pending = null;
                const q = searchQuery();
                const fig = prepareFigure(q);
                const key = scatterRangeKey();
                const measured = measureScatterRanges(fig.data, fig.layout);
                const n = filterScatterTraces(fig.data, q);
                applySelection(fig.data);
                if (lockedScatterRanges && lockedScatterKey === key) {
                    applyScatterRanges(fig.layout, lockedScatterRanges);
                } else if (q) {
                    applyScatterRanges(fig.layout, measured);
                }
                if (currentFigure().fixedRanges) applyScatterRanges(fig.layout, currentFigure().fixedRanges);
                setSearchStatus(q, n);

                const plotPromise = opts.fresh || !plotEl.data
                    ? Plotly.newPlot(plotEl, fig.data, fig.layout, PLOT_OPTS)
                    : Plotly.react(plotEl, fig.data, fig.layout, PLOT_OPTS);

                return plotPromise.then(function () {
                    bindPlotEvents();
                    if (!q) {
                        const captured = captureScatterRangesFromPlot();
                        if (captured) {
                            lockedScatterRanges = captured;
                            lockedScatterKey = key;
                        }
                    } else if (!lockedScatterRanges || lockedScatterKey !== key) {
                        lockedScatterRanges = measured;
                        lockedScatterKey = key;
                    }
                    finishSearchChrome();
                }).catch(function (err) {
                    console.error('Plot rebuild failed', err);
                }).then(function () {
                    viewBusy = false;
                    if (rebuildPlot._pending) {
                        const next = rebuildPlot._pending;
                        rebuildPlot._pending = null;
                        return rebuildPlot(next);
                    }
                });
            }

            function fillClusterNames() {
                if (!searchNameList) return;
                const names = new Set();
                FIGURES.forEach(function (def) {
                    for (let ti = 0; ti < def.scatterCount; ti++) {
                        rowsOf(def.source.data[ti] && def.source.data[ti].customdata).forEach(function (row) {
                            if (row && row[0]) names.add(String(row[0]));
                        });
                    }
                });
                Object.keys(window.GC_DYNAMICAL_AGE || {}).forEach(function (n) { names.add(n); });
                searchNameList.innerHTML = '';
                Array.from(names).sort(function (a, b) { return a.localeCompare(b); }).forEach(function (name) {
                    const opt = document.createElement('option');
                    opt.value = name;
                    searchNameList.appendChild(opt);
                });
            }

            function bindClusterSearch() {
                if (!searchInput) return;
                let debounce = null;
                function run() {
                    clearTimeout(debounce);
                    debounce = setTimeout(function () {
                        rebuildPlot();
                    }, 80);
                }
                searchInput.addEventListener('input', run);
                searchInput.addEventListener('change', run);
                searchInput.addEventListener('keydown', function (evt) {
                    if (evt.key === 'Escape') {
                        searchInput.value = '';
                        rebuildPlot();
                        searchInput.blur();
                    }
                });
            }

            function renderPlaneSwitch() {
                planeEl.innerHTML = '';
                currentPlanes().forEach((p, i) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'category-btn' + (i === planeIndex ? ' active' : '');
                    btn.innerHTML = p.label;
                    btn.setAttribute('role', 'tab');
                    btn.setAttribute('aria-selected', i === planeIndex ? 'true' : 'false');
                    btn.addEventListener('click', () => setPlane(i));
                    planeEl.appendChild(btn);
                });
            }

            function renderAxisGuide() {
                const plane = currentPlanes()[planeIndex];
                axisGuideHeading.textContent = plane.guideTitle || plane.title || 'How to read this plane';
                axisGuideBody.innerHTML = (plane.guideHtml || '') +
                    '<details class="hist-details"><summary>About the histograms</summary>' + HIST_GUIDE + '</details>';
            }

            function updateFigureChrome() {
                const def = currentFigure();
                groupingCluster.classList.toggle('is-hidden', !def.hasGrouping);
                document.getElementById('plane-cluster').classList.toggle('is-hidden', def.planes.length < 2);
                document.getElementById('colour-cluster').classList.toggle('is-hidden', !def.hasColourBy);
                document.getElementById('age-cluster').classList.toggle('is-hidden', !def.hasAge);
                document.getElementById('tags-cluster').classList.toggle('is-hidden', !def.hasTags);
                kpiGroupLabel.textContent = def.kpiLabel;
                renderAxisGuide();
                Array.from(figureEl.children).forEach((btn, i) => {
                    btn.classList.toggle('active', i === figureIndex);
                    btn.setAttribute('aria-selected', i === figureIndex ? 'true' : 'false');
                });
            }

            function setFigure(index) {
                if (index === figureIndex) return;
                figureIndex = index;
                lastCluster = null;
                isolatedCluster = null;
                selectedCluster = null;
                if (planeIndex >= currentPlanes().length) planeIndex = 0;
                stackedMode = isStacked();
                updateFigureChrome();
                renderPlaneSwitch();
                try { history.replaceState(null, '', index === 0 ? location.pathname + location.search : '#' + currentFigure().id); } catch (err) { /* ignore */ }
                rebuildPlot({ fresh: true, force: true }).then(function () {
                    Plotly.Plots.resize(plotEl);
                });
            }

            function setGrouping(index) {
                if (!currentFigure().hasGrouping || index === activeIndex) return;
                activeIndex = index;
                Array.from(switchEl.children).forEach((btn, i) => {
                    btn.classList.toggle('active', i === index);
                    btn.setAttribute('aria-selected', i === index ? 'true' : 'false');
                });
                rebuildPlot();
            }

            function setPlane(index) {
                if (index === planeIndex) return;
                planeIndex = index;
                Array.from(planeEl.children).forEach((btn, i) => {
                    btn.classList.toggle('active', i === index);
                    btn.setAttribute('aria-selected', i === index ? 'true' : 'false');
                });
                rebuildPlot();
            }

            function visibleLegend() {
                const def = currentFigure();
                const items = [];
                const seen = new Set();
                (plotEl.data || []).forEach((t, i) => {
                    if (i >= def.scatterCount || t.visible === false || t.visible === 'legendonly') return;
                    if (i % 2 !== planeIndex) return;
                    const name = t.name || 'series';
                    if (seen.has(name)) return;
                    seen.add(name);
                    const markerColor = t.marker && t.marker.color;
                    const outline = t.marker && t.marker.line && t.marker.line.color;
                    const color = typeof markerColor === 'string' ? markerColor : (outline || GREY);
                    items.push({
                        name,
                        color,
                        n: (t.customdata || []).length,
                        symbol: (t.marker && t.marker.symbol) || 'circle',
                        ringed: !!(def.hasAge && t.marker && t.marker.line && t.marker.line.width > 1),
                        grouped: def.hasGrouping
                    });
                });
                return items;
            }

            function uniqueClusterCount() {
                const def = currentFigure();
                const names = new Set();
                (plotEl.data || []).forEach((t, i) => {
                    if (i >= def.scatterCount || t.visible === false || t.visible === 'legendonly') return;
                    if (i % 2 !== planeIndex) return;
                    rowsOf(t.customdata).forEach((row) => {
                        if (row && row[0]) names.add(row[0]);
                    });
                });
                return names.size;
            }

            function refreshChrome() {
                renderAxisGuide();
                const def = currentFigure();
                document.getElementById('kpi-group').textContent = def.hasGrouping
                    ? groupings[activeIndex].label
                    : (def.kpiValueFn ? def.kpiValueFn() : (def.kpiValue || '—'));
                document.getElementById('kpi-n').textContent = String(uniqueClusterCount());
                updateKpis(lastCluster);

                const legendEl = document.getElementById('dash-legend');
                legendEl.innerHTML = '';
                visibleLegend().forEach((item) => {
                    const wrap = document.createElement('span');
                    wrap.className = 'legend-item';
                    const mark = document.createElement('span');
                    if (item.grouped) {
                        mark.className = 'legend-swatch';
                        mark.style.background = item.color;
                        mark.style.color = item.color;
                    } else if (item.ringed) {
                        mark.className = 'legend-mark legend-mark-circle';
                        mark.style.background = 'transparent';
                        mark.style.boxShadow = 'none';
                        mark.style.border = '2px solid ' + item.color;
                    } else if (item.symbol === 'diamond') {
                        mark.className = 'legend-mark legend-mark-diamond';
                    } else if (item.symbol === 'star') {
                        mark.className = 'legend-mark legend-mark-star';
                        mark.textContent = '\u2605';
                    } else {
                        mark.className = 'legend-mark legend-mark-circle';
                    }
                    wrap.appendChild(mark);
                    wrap.appendChild(document.createTextNode(item.name + ' '));
                    const cnt = document.createElement('span');
                    cnt.className = 'n';
                    cnt.textContent = item.n;
                    wrap.appendChild(cnt);
                    legendEl.appendChild(wrap);
                });
            }

            function clusterFromCustomdata(cd, seriesName) {
                return {
                    name: cd[0],
                    mass: cd[1],
                    color: cd[2],
                    group: seriesName || '—',
                    url: cd[cd.length - 1]
                };
            }

            function formatMass(mass) {
                if (mass == null || isNaN(mass)) return '—';
                return Number(mass).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' M☉';
            }

            function updateKpis(cluster) {
                document.getElementById('kpi-cluster').textContent = cluster ? cluster.name : 'Hover a cluster';
                document.getElementById('kpi-mass').textContent = cluster ? formatMass(cluster.mass) : '—';
            }

            function renderInspector(cluster) {
                const el = document.getElementById('inspector');
                const def = currentFigure();
                if (!cluster) {
                    el.innerHTML = '<p class="inspector-empty">' + def.inspectorEmpty + '</p>';
                    return;
                }
                const tile = (k, v, wide) => '<div class="insp-tile' + (wide ? ' wide' : '') + '"><span class="insp-k">' + k +
                    '</span><span class="insp-v">' + v + '</span></div>';
                const d = def.hasAge && DYN[cluster.name] ? DYN[cluster.name] : null;
                const url = cluster.url ? String(cluster.url) : '';
                el.innerHTML =
                    '<div class="insp-head"><div class="insp-name">' + escapeHtml(cluster.name) + '</div>' +
                    '<span class="insp-badge">' + escapeHtml(String(cluster.group)) + '</span></div>' +
                    '<div class="insp-grid">' +
                    tile('Mass', escapeHtml(formatMass(cluster.mass)), !d) +
                    (d ? tile('r<sub>c</sub> / r<sub>h,m</sub>', (d.rc / d.rh).toPrecision(3)) : '') +
                    (d ? tile('t<sub>rh</sub>', d.trh.toPrecision(3) + ' Gyr') : '') +
                    (d ? tile('t / t<sub>rh</sub>', (ageGyr / d.trh).toPrecision(3) + ' <span style="color:var(--color-gray-400)">@ ' + ageGyr + ' Gyr</span>') : '') +
                    (d && VALUES[cluster.name] ? tile('Concentration c', VALUES[cluster.name].conc.toPrecision(3)) : '') +
                    (d && VALUES[cluster.name] ? tile('v<sub>esc</sub>', VALUES[cluster.name].vesc.toPrecision(3) + ' km s<sup>\u22121</sup>') : '') +
                    (d && VALUES[cluster.name] ? tile('BH likelihood', VALUES[cluster.name].bhl == null ? 'n/a' : VALUES[cluster.name].bhl.toFixed(2)) : '') +
                    (d && VALUES[cluster.name] ? tile('BH candidate', VALUES[cluster.name].bhc == null ? 'n/a' : VALUES[cluster.name].bhc.toFixed(2) + ' <span style="color:var(--color-gray-400)">binned</span>') : '') +
                    (d && VALUES[cluster.name] ? tile('[Fe/H]', VALUES[cluster.name].feh == null ? 'n/a' : VALUES[cluster.name].feh.toFixed(2) + ' <span style="color:var(--color-gray-400)">binned</span>', true) : '') +
                    '</div>' +
                    (url
                        ? '<a class="btn btn-primary baumgardt-link" href="' + escapeAttr(url) + '" target="_blank" rel="noopener noreferrer">' +
                          '<i class="fas fa-external-link-alt"></i> Open in Baumgardt catalogue</a>'
                        : '');
            }

            function escapeHtml(str) {
                return String(str)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;');
            }

            function escapeAttr(str) {
                return escapeHtml(str).replace(/'/g, '&#39;');
            }
        
            return { init: init, resize: resize, setSearch: setSearch, extractScores: extractScores };
})();
