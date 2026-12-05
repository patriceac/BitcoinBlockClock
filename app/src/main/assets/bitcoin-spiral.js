const BitcoinSpiral = (() => {
    'use strict';

    const DAY = 86400000;
    const FIRST_YEAR = 2009;
    const HALVINGS = new Map([
        ['2012-11-28', 210000], ['2016-07-09', 420000],
        ['2020-05-11', 630000], ['2024-04-20', 840000]
    ].map(([date, height]) => [Date.parse(date) / DAY, height]));

    // Reserve a small central area for sub-dollar prices. Above $1 each decade
    // occupies exactly the same distance, and an early price never flips angle.
    function priceRadius(price) {
        return price < 1 ? 0.16 * price : 0.16 + Math.log10(price);
    }

    function buildPoints(seed, updates, now = Date.now(), dailyUsd = [], quote = null) {
        const start = Date.parse(seed.start) / DAY;
        const today = Math.floor(now / DAY);
        const prices = seed.prices.slice();
        function setPrice(day, price) {
            if (Number.isInteger(day) && day >= start && day <= today && Number.isFinite(price) && price > 0) {
                prices[day - start] = price;
            }
        }
        for (const [date, price] of Object.entries(updates)) setPrice(Date.parse(date) / DAY, price);
        for (const { x, y } of dailyUsd) setPrice(Date.parse(x) / DAY, Number(y));
        if (quote && Math.floor(quote.asOf / DAY) === today) setPrice(today, quote.USD);

        const points = [];
        let record = 0, turnPeak = 0, deepestDrop = 0, turnLow = null, previousTurn;
        prices.forEach((price, index) => {
            const day = start + index;
            if (!Number.isFinite(price) || price <= 0 || day > today) return;
            const time = day * DAY;
            const year = new Date(time).getUTCFullYear();
            const january = Date.UTC(year, 0, 1);
            const fraction = (time - january) / (Date.UTC(year + 1, 0, 1) - january);
            const quarter = (year - FIRST_YEAR) % 4;
            const angle = (quarter + fraction) * Math.PI / 2;
            const radius = priceRadius(price);
            const point = {
                day, year, price, high: price > record, low: false, halving: HALVINGS.get(day),
                x: radius * Math.sin(angle), y: -radius * Math.cos(angle)
            };
            const turn = Math.floor((year - FIRST_YEAR) / 4);
            if (turn !== previousTurn) {
                if (turnLow) turnLow.low = true;
                previousTurn = turn;
                turnPeak = 0;
                deepestDrop = 0;
                turnLow = point;
            }
            turnPeak = Math.max(turnPeak, price);
            const drop = 1 - price / turnPeak;
            if (drop > deepestDrop) {
                deepestDrop = drop;
                turnLow = point;
            }
            record = Math.max(record, price);
            points.push(point);
        });
        if (turnLow) {
            turnLow.low = true;
            turnLow.lowSoFar = true;
        }
        return points;
    }

    function yearLabel(quarter, latestYear) {
        const years = [];
        const end = latestYear + 3 - (latestYear - FIRST_YEAR) % 4;
        for (let year = FIRST_YEAR + quarter; year <= end; year += 4) {
            years.push(years.length ? '’' + String(year).slice(-2) : year);
        }
        return years.join(', ');
    }

    function renderChart(svg, points) {
        const { width, height } = svg.getBoundingClientRect();
        if (!width || !height || !points.length) return null;
        const compact = width < 545;
        const cx = width / 2, cy = height / 2 - (compact ? 0 : 7);
        const font = compact ? Math.min(13, Math.max(11, width / 29)) : Math.min(19, Math.max(13, width / 52));
        const sideRoom = compact ? font + 9 : Math.min(150, width * .13);
        const radius = Math.max(1, Math.min(cx - sideRoom, cy - font - 10));
        const maxPrice = points.reduce((peak, point) => Math.max(peak, point.price), 1);
        const decades = Math.max(6, Math.ceil(Math.log10(maxPrice)));
        const scale = radius / priceRadius(10 ** decades);
        const eventSize = Math.max(3, Math.min(6.5, radius * .018));
        const latest = points[points.length - 1];
        const direction = quarter => [
            (cx + radius * Math.sin(quarter * Math.PI / 2)).toFixed(2),
            (cy - radius * Math.cos(quarter * Math.PI / 2)).toFixed(2)
        ].join(' ');
        const currentQuarter = (latest.year - FIRST_YEAR) % 4;
        const grid = [], labels = [], trace = [], highs = [], events = [];
        const sector = `<path class="spiral-sector" d="M${cx} ${cy} L${direction(currentQuarter)} A${radius} ${radius} 0 0 1 ${direction(currentQuarter + 1)} Z"/>`;

        for (let spoke = 0; spoke < 8; spoke++) {
            grid.push(`<path d="M${cx} ${cy} L${direction(spoke / 2)}"/>`);
        }
        for (let exponent = 0; exponent <= decades; exponent++) {
            const value = 10 ** exponent;
            const ring = priceRadius(value) * scale;
            grid.push(`<circle cx="${cx}" cy="${cy}" r="${ring}"/>`);
            const label = value >= 1e6 ? value / 1e6 + 'M' : value >= 1e3 ? value / 1e3 + 'k' : value;
            const y = compact && exponent % 2 ? cy - 5 : cy + font + 3;
            const anchor = compact && exponent === decades ? 'end' : 'middle';
            labels.push(`<text x="${cx + ring}" y="${y}" text-anchor="${anchor}">$${label}</text>`);
        }

        // Rotate the two side labels on a narrow screen to keep the plot wide.
        const cardinal = [
            [cx, cy - radius - 7, 'middle'], [cx + radius + 5, cy, 'start'],
            [cx, cy + radius + font + 4, 'middle'], [cx - radius - 5, cy, 'end']
        ];
        cardinal.forEach(([x, y, anchor], quarter) => {
            const side = quarter % 2 === 1;
            const rotate = compact && side;
            if (rotate) x += quarter === 1 ? font / 2 : -font / 2;
            const transform = rotate ? ` transform="rotate(${quarter === 1 ? 90 : -90} ${x} ${y})"` : '';
            const fit = side && !rotate ? ` textLength="${Math.min(cx - radius + 8, font * 9.5)}" lengthAdjust="spacingAndGlyphs"` : '';
            labels.push(`<text x="${x}" y="${y}" text-anchor="${rotate ? 'middle' : anchor}"${side ? ' dominant-baseline="central"' : ''}${transform}${fit}>${yearLabel(quarter, latest.year)}</text>`);
        });

        points.forEach((point, index) => {
            const x = (cx + scale * point.x).toFixed(2);
            const y = (cy + scale * point.y).toFixed(2);
            const move = !index || point.day !== points[index - 1].day + 1;
            trace.push(`${move ? 'M' : 'L'}${x} ${y}`);
            if (point.high) highs.push(`<circle class="spiral-dot-high" cx="${x}" cy="${y}" r="${eventSize * .65}"/>`);
            if (point.halving || point.low) {
                events.push(`<circle class="spiral-dot-${point.halving ? 'halving' : 'low'}" cx="${x}" cy="${y}" r="${eventSize}"/>`);
            }
        });
        svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
        svg.innerHTML = sector + `<g class="spiral-grid">${grid.join('')}</g>` +
            `<path class="spiral-trace" stroke-width="${Math.max(2.5, eventSize * 1.14)}" d="${trace.join('')}"/>` +
            highs.join('') + events.join('') +
            `<g class="spiral-axis" text-anchor="middle" font-size="${font}">${labels.join('')}</g>` +
            `<circle class="spiral-selection" r="${eventSize + 3}"/>`;
        return { cx, cy, scale, eventSize, halo: svg.lastElementChild };
    }

    function createInspection(onRelease, delayMs) {
        let day = null, timer, mouseInside = false;
        function release() {
            mouseInside = false;
            if (day === null) return;
            clearTimeout(timer);
            day = null;
            onRelease();
        }
        return {
            get day() { return day; },
            release,
            mouseEnter() {
                mouseInside = true;
                clearTimeout(timer);
            },
            select(selectedDay, held = false) {
                clearTimeout(timer);
                day = selectedDay;
                if (day === null) mouseInside = false;
                else if (!held && !mouseInside) timer = setTimeout(release, delayMs);
            }
        };
    }

    function initialize() {
        const dialog = document.getElementById('spiralDialog');
        const svg = document.getElementById('spiralChart');
        const cacheKey = 'bitcoinSpiralDailyUsdV1';
        const formatDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' });
        const cents = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 5 });
        const status = document.getElementById('spiralFreshness');
        let updates, dailyUsd = null, points = [], selected = -1, layout, refreshTimer, fetching = false, retryAfter = 0;
        const inspection = createInspection(() => showPoint(points.length - 1), CHART_INSPECTION_DELAY_MS);

        function showPoint(index) {
            const point = points[index];
            if (!point || !layout) return;
            selected = index;
            layout.halo.setAttribute('cx', layout.cx + layout.scale * point.x);
            layout.halo.setAttribute('cy', layout.cy + layout.scale * point.y);
            document.getElementById('spiralDate').textContent = formatDate.format(point.day * DAY);
            document.getElementById('spiralPrice').textContent = point.price < 1 ? cents.format(point.price) : formatCurrencyValue(point.price, 'USD');
            const events = [];
            if (point.halving) events.push('Halving', 'Block ' + point.halving.toLocaleString('en-US'));
            if (point.low) events.push(point.lowSoFar ? 'Cycle low so far' : 'Cycle low');
            if (point.high) events.push('All-time high');
            document.getElementById('spiralEvent').textContent = events.join(' · ') || 'BTC / USD';
        }

        function draw() {
            if (dialog.open) {
                layout = renderChart(svg, points);
                showPoint(selected);
            }
        }

        function rebuild() {
            const now = Date.now();
            points = buildPoints(bitcoinSpiralHistory, updates, now, dailyUsd ?? [], mobileLatestPrices);
            const last = points.at(-1)?.day;
            status.hidden = last == null || last >= Math.floor(now / DAY);
            status.textContent = status.hidden ? '' : 'Prices through ' + formatDate.format(last * DAY);
            const index = inspection.day === null ? -1 : points.findIndex(point => point.day === inspection.day);
            selected = index < 0 ? points.length - 1 : index;
            draw();
        }

        function updateFromDashboard(daily) {
            if (daily) dailyUsd = daily;
            if (dialog.open) rebuild();
        }

        async function refresh() {
            if (!dialog.open || document.hidden || !points.length || fetching) return;
            // A live quote for today can arrive while the daily archive still has days to fill.
            const latest = buildPoints(bitcoinSpiralHistory, updates).at(-1).day;
            const missing = Math.floor(Date.now() / DAY) - latest;
            if (missing <= 0 || Date.now() < retryAfter) return;
            fetching = true;
            retryAfter = Date.now() + 15 * 60000;
            try {
                const url = `https://api.blockchain.info/charts/market-price?timespan=${missing + 2}days&format=json&sampled=false&cors=true`;
                const data = await fetchJsonMetric(url, 'Bitcoin Spiral daily history');
                const today = Math.floor(Date.now() / DAY);
                const valid = (data.values || []).filter(({ x, y }) =>
                    Number.isInteger(x) && x >= (latest - 2) * 86400 && x < (today + 1) * 86400 && Number.isFinite(y) && y > 0);
                if (!valid.length) return;
                updates = { ...updates, ...getLocalStorageData(cacheKey), ...mapBlockchainChartValues(valid) };
                setLocalStorageData(cacheKey, updates);
                rebuild();
            } catch (error) {
                console.warn('Bitcoin Spiral is showing its saved history.', error);
            } finally {
                fetching = false;
            }
        }

        function inspectPoint(index, held = false) {
            if (!points[index]) return;
            inspection.select(points[index].day, held);
            if (selected !== index) showPoint(index);
        }

        function inspect(event) {
            if (!layout || !event.isPrimary || (event.type === 'pointermove' && event.pointerType === 'touch' && !event.buttons)) return;
            const bounds = svg.getBoundingClientRect();
            const x = (event.clientX - bounds.left - layout.cx) / layout.scale;
            const y = (event.clientY - bounds.top - layout.cy) / layout.scale;
            let nearest = -1, landmark = -1;
            let distance = ((event.pointerType === 'touch' ? 20 : 12) / layout.scale) ** 2;
            let landmarkDistance = ((layout.eventSize + 2) / layout.scale) ** 2;
            points.forEach((point, index) => {
                const d = (point.x - x) ** 2 + (point.y - y) ** 2;
                if (d < distance) { distance = d; nearest = index; }
                if ((point.halving || point.low) && d < landmarkDistance) { landmarkDistance = d; landmark = index; }
            });
            const next = landmark >= 0 ? landmark : nearest;
            if (next >= 0) inspectPoint(next, svg.hasPointerCapture(event.pointerId));
        }

        document.getElementById('openSpiral').addEventListener('click', () => {
            updates = getLocalStorageData(cacheKey);
            inspection.select(null);
            dialog.showModal();
            rebuild();
            if (dailyUsd === null) {
                getDataForChart('USD').then(daily => {
                    if (dailyUsd === null) updateFromDashboard(daily);
                }).catch(error => console.warn('Could not read the dashboard price history.', error));
            }
            refresh();
            clearInterval(refreshTimer);
            refreshTimer = setInterval(refresh, 15 * 60000);
        });
        document.getElementById('closeSpiral').addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', event => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
        });
        dialog.addEventListener('close', () => {
            if (dialog.open) return;
            clearInterval(refreshTimer);
            inspection.select(null);
        });
        dialog.addEventListener('keydown', event => event.stopPropagation());
        dialog.addEventListener('keyup', event => event.stopPropagation());
        document.addEventListener(DASHBOARD_PRICE_EVENT, event => updateFromDashboard(event.detail));
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('online', () => { retryAfter = 0; refresh(); });
        new ResizeObserver(draw).observe(svg);
        svg.addEventListener('pointerenter', event => {
            if (event.pointerType === 'mouse') inspection.mouseEnter();
        });
        svg.addEventListener('pointermove', inspect);
        svg.addEventListener('pointerleave', event => {
            if (event.pointerType === 'mouse') inspection.release();
        });
        svg.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0) return;
            if (event.pointerType !== 'mouse') svg.setPointerCapture(event.pointerId);
            inspect(event);
        });
        svg.addEventListener('lostpointercapture', event => {
            if (event.isPrimary && dialog.open) inspection.select(inspection.day);
        });
        svg.addEventListener('keydown', event => {
            const keys = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: points.length - 1 };
            if (!Object.hasOwn(keys, event.key)) return;
            event.preventDefault();
            inspectPoint(Math.max(0, Math.min(points.length - 1, keys[event.key])));
        });
    }

    return { buildPoints, priceRadius, yearLabel, createInspection, initialize };
})();

if (typeof module === 'object' && module.exports) module.exports = BitcoinSpiral;
else BitcoinSpiral.initialize();
