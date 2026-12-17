# Milky Way Globular Cluster Lab — Guide & Math Reference

This standalone reference explains how to use each of the 12 sub-apps in the Globular Cluster Lab (`science/gc-explorer.html`), how to interpret their plots, and the exact mathematics implemented in `science/gc-lab/*.js`.

---

## 1. Dataset, Coordinates & Shared State

### Dataset
The lab contains **172 Milky Way globular clusters** (29 properties plus 6D kinematics and errors for 165 clusters), merged from Baumgardt's catalogue (`gc-explorer-data.js`), King concentrations and kick-study flags (`gc-dynamical-age-data.js`), and lazy-loaded black-hole diagnostic scores (`bh-likelihood-*.js`).

### Coordinate Convention
Baumgardt's catalogue places the Sun at $X_\odot = +8.18\ \text{kpc}$. Internally, all orbit integrations, angular momenta, 3D plots, and Galactic sky coordinates convert to the standard **right-handed Galactocentric frame** (Astropy / `galpy` / Gaia DR3) with the North Galactic Pole along $+z$ and the Sun at $(-8.18, 0, 0)\ \text{kpc}$:

$$
(x, y, z) = (-X, Y, Z), \qquad (v_x, v_y, v_z) = (-U, V, W).
$$

In this frame, disk rotation is **clockwise** when viewed from $+z$, so:
- $L_z < 0$ is **prograde** (same sense as the Sun, $L_{z,\odot} \approx -1.9\times 10^3\ \text{kpc\,km\,s}^{-1}$),
- $L_z > 0$ is **retrograde**.

Units used in the orbit integrator are $\text{kpc}$, $\text{km\,s}^{-1}$, and $M_\odot$, with:

$$
G = 4.3009172706 \times 10^{-6}\ \text{kpc}\,(\text{km\,s}^{-1})^2\,M_\odot^{-1}, \qquad 1\ \text{kpc}/(\text{km\,s}^{-1}) = 0.97779222\ \text{Gyr}.
$$

### Colour-Scale Mapping (Viridis)
Every canvas plot that uses Viridis maps a cluster value $v$ linearly between the **5th and 95th percentiles** $(c_0, c_1) = (Q_{0.05}, Q_{0.95})$ of the full Milky Way sample (clamped to $[0, 1]$):

$$
t = \operatorname{clip}\!\left(\frac{v - c_0}{c_1 - c_0},\, 0,\, 1\right).
$$

Clipping at the 5th and 95th percentiles prevents a single extreme outlier (e.g. $\omega$ Cen in mass or Crater in $R_{\text{GC}}$) from compressing the entire colourbar.

### Shared Controls & Workflow Tools
- **Selection & comparison:** Click any point/row to select it; **Shift+Click** to compare up to **6** additional clusters (7 total including the primary). Click **`× Clear`** in the top strip (or press **`Esc`**) to clear.
- **Global filters:** Open **Filters** to filter by population preset, numeric ranges ($[\text{Fe/H}]$, $R_{\text{circ}}$, $M$), or saved tags/notes. Filters apply simultaneously across all 11 sub-apps.
- **CSV / model overlay:** Upload via **Filters → Overlay CSV** (use **Template** for column names) or drag and drop any `.csv` onto the page. Matching columns render as cyan diamonds (and an optional connected track) in **Explore**, **Orbits** ($R_p$–$R_a$), and **Distributions** (bottom rug ticks).
- **Notes & tags:** Saved in browser `localStorage` (`gce_lab_notes_v1`). Edit inside the **Explore** inspector; export/import as JSON from **Filters**.
- **Shareable URL snapshots:** Click **Share** to copy a hash URL encoding the current view, selection, compared clusters, filters, axes, potential, theme, and assumed age.
- **Publication export:** Click **Export ▾** on any plot for 1× current theme, 3× Hi-Res current theme, or 3× Hi-Res white-background PNG (temporarily re-rendered at $\text{DPR} = 3$ in light mode).
- **Shortcuts:** `1`–`5` jump to the 5 core apps; `/` focuses global search; `Esc` resets scatter zoom, closes the filter drawer, blurs inputs, or clears selection.

---

## 2. Core Workbench

### 2.1 Explore (`#explore`)
**Purpose:** Custom 2D scatter plane with marginal KDEs, running trends, regression, density contours, and the full cluster inspector.

**How to use:** Pick a preset or X/Y/Colour variables, toggle log axes, drag a box to zoom, double-click (or `Esc`) to reset zoom, `Ctrl/Cmd+Click` a dot to open its Baumgardt catalogue page. Click **`f(x)`** to plot custom JavaScript/Math expressions of any variable (e.g. `log10(m5 / rh_m)`).

**Math:**
- **Marginal KDE (Gaussian, Silverman's rule):**
  $$\hat{f}(x) = \frac{1}{n h \sqrt{2\pi}} \sum_{i=1}^n \exp\!\left(-\frac{(x - x_i)^2}{2h^2}\right), \qquad h = 0.9 \min\!\left(\sigma,\, \frac{\text{IQR}}{1.34}\right) n^{-1/5}.$$
  On log axes, the KDE is evaluated in $\log_{10}$ space.
- **Running median + IQR:** Sorts points by $x$, partitions into $5 \le n_b \le 9$ equal-count quantile bins, and plots bin median with a shaded $[Q_{0.25}, Q_{0.75}]$ band.
- **OLS linear fit:** Fits $y = m x + b$ in the *plotted* coordinates (i.e. a power law $y \propto x^m$ when both axes are log-scaled):
  $$m = \frac{\sum (x_i - \bar{x})(y_i - \bar{y})}{\sum (x_i - \bar{x})^2}, \qquad b = \bar{y} - m\bar{x}, \qquad R^2 = \frac{[\sum (x_i - \bar{x})(y_i - \bar{y})]^2}{\sum (x_i - \bar{x})^2 \sum (y_i - \bar{y})^2}.$$
- **Spearman rank correlation ($r_s$):** Pearson correlation applied to mid-ranked values $R(x_i), R(y_i)$ (handling ties with average ranks). Robust to monotonic nonlinearities and outliers.
- **2D density contours:** Evaluates a 2D isotropic Gaussian KDE in screen coordinates on a $28 \times 24$ grid and traces iso-contours at $22\%$, $48\%$, and $74\%$ of peak density via marching squares.
- **Dynamical age:** When `t / t_rh (assumed age)` is plotted, $\tau_{\text{dyn}} = t_{\text{age}} / t_{rh}$, where $t_{\text{age}}$ is set by the slider (default $12\ \text{Gyr}$).
- **Similar-cluster twins:** Euclidean distance in standardized (z-score) space across $(R_{\text{circ}}, e, M, [\text{Fe/H}], r_{h,m}, r_c/r_{h,m}, M/M_{\text{ini}})$, log-transforming $R_{\text{circ}}, M, r_{h,m}$ first. Requires at least 4 shared finite features.

---

### 2.2 Orbits (`#orbits`)
**Purpose:** Live 3D Galactocentric orbit integration, potential comparison, rotation curve, Lindblad diagram, and disk-shock / time-series diagnostics.

**How to use:**
- **3D Orbit Map:** Choose a potential (or *Compare all 8*), projection (`X–Y + Y–Z`, `X–Y`, `Y–Z`, `X–Z`, `R–Z`), integration span, Milky Way background (ESA/Gaia 2025 calibrated map + Reid+19 spiral arms), and toggle **MC errors** (30 seeded Gaia-error draws). Scroll to zoom, double-click to reset, click **▶ Animate** to play.
- **Lindblad Diagram (`E, L_z`):** Drag a box or scroll to zoom, double-click or click **Reset zoom** to reset (resets automatically when switching potentials).
- **Orbit Time Series & Disk Shocks:** Hover or select any 6D cluster to inspect $R_{\text{GC}}(t)$, $Z(t)$, or relative invariant drift $\Delta E / |E_0|$.

**Building-block potentials used across the 8 Milky Way models:**
- **Plummer bulge:** $\Phi(r) = -\dfrac{GM}{\sqrt{r^2 + b^2}}$.
- **Hernquist bulge / LMC:** $\Phi(r) = -\dfrac{GM}{r + c}$.
- **Miyamoto–Nagai disk:** $\Phi(R, z) = -\dfrac{GM}{\sqrt{R^2 + (a + \sqrt{z^2 + b^2})^2}}$.
- **NFW halo:** $\Phi(r) = -\dfrac{GM}{r}\ln\!\left(1 + \dfrac{r}{r_s}\right)$.
- **Irrgang+13 I truncated Allen–Santillán halo** ($r < \Lambda = 200\ \text{kpc}$, $a_h = 2.562\ \text{kpc}$):
  $$\Phi(r) = \frac{GM_h}{a_h}\left[\ln\!\left(1 + \frac{r}{a_h}\right) - \ln\!\left(1 + \frac{\Lambda}{a_h}\right) - \frac{\Lambda/a_h}{1 + \Lambda/a_h}\right],$$
  matching smoothly to a Keplerian potential $-GM_{\text{tot},h}/r$ for $r \ge \Lambda$.
- **Rotating triaxial Long & Murali (1992) bar** (`irrgang1_bar`, Wegg+15 angle $\phi_0 = 27^\circ$, tunable $\Omega_b$, default $38\ \text{km\,s}^{-1}\,\text{kpc}^{-1}$, $M_b = 10^{10}\,M_\odot$, $(a, b, c) = (4.0, 0.8, 0.3)\ \text{kpc}$):
  $$\Phi(x,y,z) = \frac{GM_b}{2a}\ln\!\left(\frac{x - a + T_-}{x + a + T_+}\right), \qquad T_\pm = \sqrt{(a \pm x)^2 + y^2 + \left(b + \sqrt{c^2 + z^2}\right)^2}.$$
- **Coupled MW + LMC reflex** (`irrgang1_lmc`): Pre-integrates the LMC ($M = 1.38\times 10^{11}\,M_\odot$, $c = 16\ \text{kpc}$, present-day $\mathbf{r}_0 = (-1.0, -41.0, -27.8)\ \text{kpc}$, $\mathbf{v}_0 = (-57, -226, +221)\ \text{km\,s}^{-1}$) in `irrgang1` including the non-inertial reflex acceleration of the MW frame, then adds both direct and reflex LMC accelerations to each cluster.
- **Additional presets:** `irrgang2`, `irrgang3` (Irrgang+13 II & III), `bovy14` (Bovy 2015 `MWPotential2014`), `gala17` (`MilkyWayPotential` v1), and `lm10` (Law & Majewski 2010 triaxial logarithmic halo).

**Integrator & conserved quantities:**
- Second-order **velocity-Verlet (kick–drift–kick) leapfrog** marched backward and forward from $t = 0$ (220 output steps each way; internal timestep capped at $0.12\ \text{Myr}$ for inner/bulge clusters and $0.4\ \text{Myr}$ otherwise).
- **Specific energy** (static potentials):
  $$E = \frac{1}{2}|\mathbf{v}|^2 + \Phi(\mathbf{r}).$$
- **Jacobi integral** (rotating-bar potential; note $L_z < 0$ is prograde, so the conserved quantity in the bar frame is):
  $$E_J = E + \Omega_b L_z.$$
- **Relative drift:** $\max_t |I(t) - I_0| / |I_0|$. (Not conserved in the time-dependent `irrgang1_lmc` model.)
- **Circular & escape speeds** (Rotation Curve panel):
  $$v_c(R) = \sqrt{R\,\left|\frac{\partial \Phi}{\partial R}\right|_{z=0}}, \qquad v_{\text{esc}}(R) = \sqrt{2\max(0, -\Phi(R, 0, 0))}.$$
- **Angular momentum & Lindblad diagram:**
  $$\mathbf{L} = \mathbf{r} \times \mathbf{v}, \qquad L_z = x v_y - y v_x, \qquad L_\perp = \sqrt{L_x^2 + L_y^2}.$$
  The dashed envelope marks circular orbits $(L_z, E) = (\pm R v_c(R),\, \tfrac{1}{2}v_c^2 + \Phi(R))$ from $R = 0.15$ to $250\ \text{kpc}$. Progenitor ellipses are approximate visual guides shifted vertically by $\Phi(-8.18, 0, 0)$ to align across potentials.
- **Disk crossings & pericentres:** `Disk crossings` counts sign changes of $z(t)$ over the full integrated span $2 T_{\text{half}}$; the crossing rate is $N_{\text{cross}} / (2 T_{\text{half}})$. `Pericentres` counts local minima of $r(t)$ within the lowest $25\%$ of $[r_{\min}, r_{\max}]$.

---

### 2.3 Distributions (`#dist`)
**Purpose:** Compare 1D density (KDE) or cumulative (EDF) distributions across sub-populations, and brush-filter the entire lab.

**How to use:** Pick a property and split mode (*Selection vs Full MW*, metallicity bimodality, Galactic zone, eccentricity, core state, mass survival). **Drag horizontally** across the main plot to filter the entire lab to that range; double-click or click **Clear brush** to clear. Click any small-multiple card below to inspect it above.

**Math:**
- **Two-sample Kolmogorov–Smirnov (KS) test** (shown when exactly 2 groups are compared):
  $$D = \sup_x |F_1(x) - F_2(x)|, \qquad n_e = \frac{n_1 n_2}{n_1 + n_2}, \qquad \lambda = \left(\sqrt{n_e} + 0.12 + \frac{0.11}{\sqrt{n_e}}\right) D,$$
  with asymptotic $p$-value $p \approx 2 \sum_{k=1}^{8} (-1)^{k-1} e^{-2 k^2 \lambda^2}$.
- **Sample skewness:** $g_1 = \frac{1}{n} \sum_{i=1}^n \left(\frac{x_i - \bar{x}}{s}\right)^3$.

---

### 2.4 Correlations (`#corr`)
**Purpose:** Overview of pairwise monotonic relationships and a searchable, sortable cluster table.

**How to use:** Hover any matrix cell for $(r_s, N)$; **click any cell or ranked pair** to jump straight to **Explore** with those exact X/Y axes. Click column headers in the table to sort; click a row to select. A gold bookmark icon marks clusters with a saved note or tag.

**Math:** Uses the same tie-adjusted **Spearman $r_s$** as Explore across the 19 key variables in `CORR_KEYS` (computed on the currently filtered selection).

---

### 2.5 BH Diagnostics (`#bh`)
**Purpose:** Lazy-loaded Plotly diagnostic suite combining residual planes, structure & kinematics overview, linked 8-panel histograms, and dynamical-age kick-grid views.

**How to use:** Switch diagnostic figures at the top, choose clustering/grouping method, diagnostic plane, or colour variable, and toggle linked histograms or name tags. Hovering a cluster lights its bin across all 8 histograms; clicking selects and syncs it across the lab; clicking again opens its Baumgardt catalogue page.

*(Detailed per-axis descriptions are shown directly inside the app's collapsible Guide panel.)*

---

## 3. Extended Labs

### 3.0 Cluster Gallery & Dossier (`#gallery`)
**Purpose:** Visual card browser of all 172 clusters opening into a Baumgardt-style individual cluster dossier with an interactive sky viewer.

**Data sources:** Thumbnails are fetched lazily (24 per batch) from CDS Strasbourg's public **HiPS2FITS** service (`DSS2 Color` or `2MASS Color`) using Sesame name resolution (`Ter_` → `Terzan`, `Djor_` → `Djorg`, `Rup_` → `Ruprecht`, `Ton_` → `Tonantzintla`, `Mer_5` → `Mercer 5`). Opening a dossier lazy-loads **Aladin Lite v3** (`DSS2`, `Pan-STARRS DR1`, `2MASS`, `DECaLS DR5`, `allWISE`) and links directly to the cluster's page on Holger Baumgardt's catalogue.

**Angular radii & smart FOV:** Given heliocentric distance $d_\odot$ (kpc) from $(X, Y, Z)$ and physical radius $r$ (pc):
$$\theta\ [\text{deg}] = \frac{r}{1000\, d_\odot} \cdot \frac{180}{\pi}, \qquad \text{FOV} = \operatorname{clip}\!\left(7.5\,\theta_{h,m},\, 0.08^\circ,\, 0.85^\circ\right).$$
When Aladin resolves `(RA, Dec)` via Sesame, concentric circles are drawn for $r_c$ (coral), $r_{h,m}$ (sky), and $r_J$ (amber), with their values shown in arcminutes ($60\theta$).

### 3.1 Progenitors & AMR (`#progenitors`)
**Purpose:** Inspect the age–metallicity relation (AMR) alongside orbital integrals of motion to separate *in-situ* from accreted clusters.

**Important caveat:** The 7-group assignment in `classifyProgenitor()` is a **simple kinematic heuristic** inspired by Massari et al. (2019), not a published probabilistic membership. With $\Delta E = (E - \Phi(-8.18, 0, 0)) / 10^5\ \text{km}^2\,\text{s}^{-2}$ (in `irrgang1`) and $L_z, L_\perp$ in $10^3\ \text{kpc\,km\,s}^{-1}$, clusters are assigned in priority order:
1. **Main Bulge:** $R_a < 3.5\ \text{kpc}$.
2. **Main Disk:** $L_z < -0.4$, $L_\perp < 0.75$, $e < 0.55$, $\Delta E < 0.45$.
3. **Sagittarius:** $L_\perp > 1.8$, $-4.8 < L_z < -0.3$, $\Delta E > 0.6$.
4. **Helmi Streams:** $-2.5 < L_z < -0.5$, $0.75 \le L_\perp \le 3.0$, $0.3 \le \Delta E \le 0.95$.
5. **Sequoia:** $L_z > 0.9$, $\Delta E > 0.45$.
6. **GSE:** $|L_z| \le 0.95$, $e \ge 0.6$.
7. **High-E / Unassoc.:** Everything else (or missing 6D kinematics).

Dashed *in-situ* and *accreted* AMR tracks are schematic reference curves (Forbes & Bridges 2010 / Leaman+13).

---

### 3.2 Tidal & Dissolution (`#tidal`)
**Purpose:** Explore present-day tidal filling and project future cluster dissolution.

**Math & caveat:** Dragging $\Delta t \in [0, 20]\ \text{Gyr}$ applies a simplified **constant-rate (linear) mass-loss approximation** using each cluster's present remaining dissolution time $T_{\text{diss}}$:

$$
f(\Delta t) = \max\!\left(0,\, 1 - \frac{\Delta t}{T_{\text{diss}}}\right), \qquad M(\Delta t) = M_0 f(\Delta t), \qquad r_J(\Delta t) = r_{J,0}\,[f(\Delta t)]^{1/3}.
$$

Clusters with $f \le 0.005$ are flagged as dissolved (red `×` markers). Because $r_{h,m}$ is held fixed, the projected tidal filling factor scales as $(r_{h,m}/r_J)(\Delta t) \propto f^{-1/3}$. Real mass loss depends on evolving structure, core collapse, and time-varying tides, so treat this as a first-order visual projection.

The survival plot shows $S(t) = 100\% \times \frac{1}{N} \sum \mathbb{I}(T_{\text{diss}, i} > t)$ for the full sample and three $R_{\text{circ}}$ zones.

---

### 3.3 Compare Studio (`#compare`)
**Purpose:** Side-by-side comparison of up to 7 clusters (primary + up to 6 compared).

**Plots:**
- **Radar chart:** Plots each cluster's **empirical MW percentile** $P(x \le x_i) \in [0, 1]$ on 9 axes.
- **Orbit overlay:** Integrates and overlays $\pm 0.5\ \text{Gyr}$ `irrgang1` X–Y orbits (or 2D schematic ellipses if 6D kinematics are absent).
- **Parallel coordinates:** Normalizes each axis to $[Q_{0.02}, Q_{0.98}]$ (in $\log_{10}$ space for skewed variables) over the full MW sample shown in faint grey.

---

### 3.4 All-Sky Galactic Map (`#sky`)
**Purpose:** Visualize the 172 clusters across the sky in Galactic coordinates $(l, b)$.

**Coordinate conversion:** From the Sun at $(-R_\odot, 0, 0)$ with $R_\odot = 8.18\ \text{kpc}$:

$$
\Delta x = -X + R_\odot, \quad \Delta y = Y, \quad \Delta z = Z, \quad d_\odot = \sqrt{\Delta x^2 + \Delta y^2 + \Delta z^2},
$$
$$
l = \operatorname{atan2}(\Delta y, \Delta x), \qquad b = \arcsin\!\left(\frac{\Delta z}{d_\odot}\right).
$$

Setting $\lambda = -l$ places **increasing Galactic longitude to the left** (standard astronomical convention).

- **Mollweide (equal-area):** Solves $2\theta + \sin(2\theta) = \pi \sin b$ via Newton iteration, then $(x_{\text{proj}}, y_{\text{proj}}) = \left(\frac{\lambda}{\pi}\cos\theta,\, \sin\theta\right)$.
- **Aitoff:** With $\alpha = \arccos(\cos b \cos(\lambda/2))$ and $\operatorname{sinc}\alpha = (\sin\alpha)/\alpha$,
  $$x_{\text{proj}} = \frac{2\cos b \sin(\lambda/2)}{\operatorname{sinc}\alpha}, \qquad y_{\text{proj}} = \frac{\sin b}{\operatorname{sinc}\alpha}.$$

---

### 3.5 3D Milky Way Viewer (`#mw3d`)
**Purpose:** Interactive rotatable 3D view (lazy-loaded **Plotly `scatter3d`**) of all 6D clusters, disk reference rings ($5, 8.18, 15, 30\ \text{kpc}$), GC, Sun, LMC, and live integrated 3D orbits of the active/compared clusters in the right-handed $(x, y, z)$ frame with `aspectmode: 'data'` (true 1:1:1 spatial aspect ratio).

---

### 3.6 PCA & K-Means Sandbox (`#pca`)
**Purpose:** Unsupervised dimensionality reduction and clustering on any chosen subset of numeric properties.

**Math:**
1. **Complete-case filtering & log transform:** Rows missing any chosen feature (or $\le 0$ for log-flagged variables) are excluded. Skewed variables (those with `VARS[k][1] === true`) are transformed via $\log_{10}$.
2. **Standardization:** $Z_{ij} = (X_{ij} - \bar{X}_j) / s_j$ (sample standard deviation $s_j$ with $n - 1$ denominator).
3. **PCA:** Computes the symmetric $p \times p$ covariance matrix $\mathbf{\Sigma} = \frac{1}{n-1}\mathbf{Z}^\top \mathbf{Z}$ and solves for all eigenvalues $\lambda_m$ and eigenvectors $\mathbf{v}_m$ via **cyclic Jacobi rotations** (converged to off-diagonal $< 10^{-10}$).
   - Scores: $S_{im} = \mathbf{Z}_i \cdot \mathbf{v}_m$.
   - Explained variance ratio: $\lambda_m / \sum_{r=1}^p \lambda_r$.
   - Biplot arrows: scaled in the direction of $\sqrt{\lambda_m}\, v_{jm}$ (correlation loadings).
4. **K-Means++:** Clusters the standardized matrix $\mathbf{Z}$ (not just PC1–PC2) using seeded K-Means++ initialization and up to 30 Lloyd iterations. Click **↻** to re-run with a new seed.
