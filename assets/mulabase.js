/**
 * Mulabase calculators for WordPress: front-end widgets.
 *
 * The rules (tax bands, fee tables…) come from the site's own cached copy,
 * printed into the page as window.MulabaseData. Everything is calculated
 * here in the visitor's browser: no request goes to Mulabase from the page.
 * The maths mirrors the engines that power mulabase.com.
 */
(function () {
	'use strict';

	var DATA = window.MulabaseData || { calculators: {}, i18n: {} };
	var T = DATA.i18n || {};
	var t = function (key, fallback) {
		return T[key] || fallback;
	};

	/* ── Engines ─────────────────────────────────────────────────────────── */

	function applyBrackets(amount, brackets) {
		var remaining = amount, lower = 0, total = 0, parts = [];
		for (var i = 0; i < brackets.length; i++) {
			var b = brackets[i];
			if (remaining <= 0) break;
			var width = b.upTo === null ? remaining : Math.max(0, b.upTo - lower);
			var chunk = Math.min(remaining, width);
			var tax = chunk * b.rate;
			parts.push({ from: lower, to: b.upTo, rate: b.rate, amount: chunk, tax: tax });
			total += tax;
			remaining -= chunk;
			if (b.upTo !== null) lower = b.upTo;
		}
		return { total: total, parts: parts };
	}

	function clamp(n, min, max) {
		return Math.min(max === undefined || max === null ? Infinity : max, Math.max(min === undefined || min === null ? -Infinity : min, n));
	}

	function incomeTax(cfg, gross, extra) {
		extra = extra || {};
		var baseOf = function (d) {
			return d.base && d.base.indexOf('input:') === 0 ? extra[d.base.slice(6)] || 0 : gross;
		};
		var deductions = (cfg.deductions || []).map(function (d) {
			var base = baseOf(d);
			var amount = d.fixed || 0;
			if (d.brackets) amount += applyBrackets(base, d.brackets).total;
			if (d.rate !== undefined) amount += base * d.rate;
			amount = clamp(amount, d.min, d.max);
			if (base <= 0 && d.fixed === undefined) amount = 0;
			return { key: d.key, label: d.label, amount: amount, reducesTaxable: !!d.reducesTaxable };
		});
		var allowances = (cfg.allowances || []).map(function (a) {
			var amount = a.fixed || 0;
			if (a.rateOfInput) amount += (extra[a.rateOfInput.input] || 0) * a.rateOfInput.rate;
			if (a.rateOfGross) amount += gross * a.rateOfGross;
			return { label: a.label, amount: Math.min(amount, a.cap === undefined ? Infinity : a.cap) };
		});
		var sum = function (list, pred) {
			return list.filter(pred || function () { return true; }).reduce(function (s, x) { return s + x.amount; }, 0);
		};
		var taxable = Math.max(0, gross - sum(deductions, function (d) { return d.reducesTaxable; }) - sum(allowances));
		var bands = applyBrackets(taxable, cfg.bands);
		var reliefs = (cfg.reliefs || []).map(function (r) {
			var amount = r.amount || 0;
			if (r.rateOfDeduction) {
				var d = deductions.filter(function (x) { return x.key === r.rateOfDeduction.key; })[0];
				amount += Math.min((d ? d.amount : 0) * r.rateOfDeduction.rate, r.rateOfDeduction.cap === undefined ? Infinity : r.rateOfDeduction.cap);
			}
			return { label: r.label, amount: amount };
		});
		var exempt = cfg.exemptUpTo !== undefined && gross <= cfg.exemptUpTo;
		var tax = exempt ? 0 : Math.max(0, bands.total - sum(reliefs));
		var deductionTotal = sum(deductions);
		var marginal = 0;
		for (var i = bands.parts.length - 1; i >= 0; i--) if (bands.parts[i].amount > 0) { marginal = bands.parts[i].rate; break; }
		return {
			gross: gross, deductions: deductions, deductionTotal: deductionTotal, taxable: taxable, bands: bands.parts,
			reliefs: reliefs, tax: tax, net: gross - deductionTotal - tax, effectiveRate: gross ? tax / gross : 0, marginalRate: exempt ? 0 : marginal,
		};
	}

	function tariffFee(fee, amount) {
		if (fee === null || fee === undefined) return null;
		if (typeof fee === 'number') return fee;
		var f = Math.round(amount * fee.pct) / 100;
		return fee.cap !== undefined ? Math.min(f, fee.cap) : f;
	}

	function tariff(cfg, amount) {
		var row = null;
		for (var i = 0; i < cfg.rows.length; i++) {
			var r = cfg.rows[i], next = cfg.rows[i + 1];
			if (amount >= r.min && (r.max === null || amount <= r.max || amount < (next ? next.min : -Infinity))) { row = r; break; }
		}
		return {
			row: row,
			fees: cfg.columns.map(function (c) { return { key: c.key, label: c.label, fee: row ? tariffFee(row.values[c.key], amount) : null }; }),
			outOfRange: !row,
		};
	}

	function bankFees(cfg, bankKey, amount) {
		var withTax = function (fee, included) {
			return fee === null || !cfg.tax || included ? fee : Math.round(fee * (1 + cfg.tax.rate) * 100) / 100;
		};
		var banks = cfg.banks.map(function (b) {
			var sched = cfg.schedules[b.schedule];
			var band = sched ? sched.bands.filter(function (x) { return amount >= x.min && amount <= x.max; })[0] : null;
			var fee = band ? band.fee : null;
			return { key: b.key, name: b.name, note: b.note, schedule: b.schedule, fee: fee, total: withTax(fee, b.taxIncluded), outOfRange: !band };
		});
		var bank = banks.filter(function (b) { return b.key === bankKey; })[0] || banks[0];
		var ranked = banks.filter(function (b) { return b.total !== null; }).sort(function (a, b) { return a.total - b.total; });
		return { bank: bank, banks: banks, cheapest: ranked[0] || null, ranked: ranked };
	}

	function savings(cfg, principal, monthly, years, ratePct) {
		var r = ratePct / 100;
		var perMonth = cfg.compounding === 'daily' ? Math.pow(1 + r / 365, 365 / 12) - 1 : cfg.compounding === 'monthly' ? r / 12 : Math.pow(1 + r, 1 / 12) - 1;
		var wht = cfg.withholdingTax || 0;
		var months = Math.round(years * 12);
		var balance = principal, contributed = principal, taxPaid = 0;
		for (var m = 1; m <= months; m++) {
			var g = balance * perMonth, tx = g * wht;
			taxPaid += tx;
			balance += g - tx + monthly;
			contributed += monthly;
		}
		return { balance: balance, contributed: contributed, earnings: balance - contributed, taxPaid: taxPaid };
	}

	function dividend(cfg, shares, deposits) {
		var wht = cfg.withholdingTax || 0;
		return cfg.saccos.map(function (s) {
			var gross = (shares * s.dividend) / 100 + (deposits * s.interest) / 100;
			return { name: s.name, year: s.year, dividend: s.dividend, interest: s.interest, gross: gross, net: gross * (1 - wht) };
		}).sort(function (a, b) { return b.net - a.net; });
	}

	function loan(cfg, principal, ratePct, months) {
		var r = ratePct / 100 / 12, payment, totalInterest;
		if (cfg.method === 'flat') {
			totalInterest = principal * (ratePct / 100) * (months / 12);
			payment = (principal + totalInterest) / months;
		} else {
			payment = r === 0 ? principal / months : (principal * r) / (1 - Math.pow(1 + r, -months));
			totalInterest = payment * months - principal;
		}
		var fees = (cfg.fees || []).reduce(function (s, f) { return s + (f.fixed || 0) + principal * (f.rate || 0); }, 0);
		return { payment: payment, totalInterest: totalInterest, fees: fees, totalCost: principal + totalInterest + fees };
	}

	/* ── Helpers ─────────────────────────────────────────────────────────── */

	function money(currency, n) {
		if (n === null || n === undefined || !isFinite(n)) return '—';
		var r = Math.round(n * 100) / 100;
		var digits = Number.isInteger(r) ? 0 : 2;
		return currency + ' ' + r.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
	}
	function pct(r, dp) {
		return (r * 100).toFixed(dp === undefined ? 1 : dp).replace(/\.0+$/, '') + '%';
	}
	function num(v) {
		var s = String(v === undefined || v === null ? '' : v).trim().toLowerCase().replace(/[,\s_]/g, '');
		var m = s.match(/^(\d+(?:\.\d+)?)([km])?$/);
		if (!m) return NaN;
		return Number(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1);
	}
	function el(tag, attrs, children) {
		var node = document.createElement(tag);
		attrs = attrs || {};
		for (var k in attrs) {
			if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
			if (k === 'class') node.className = attrs[k];
			else if (k === 'text') node.textContent = attrs[k];
			else if (k.indexOf('on') === 0) node.addEventListener(k.slice(2), attrs[k]);
			else node.setAttribute(k, attrs[k]);
		}
		(children || []).forEach(function (c) { if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
		return node;
	}
	function field(label, input, hint) {
		return el('label', { class: 'swp-field' }, [el('span', { class: 'swp-label', text: label }), input, hint ? el('span', { class: 'swp-hint', text: hint }) : null]);
	}
	function numberInput(value, onInput) {
		return el('input', { class: 'swp-input', type: 'text', inputmode: 'decimal', value: value, autocomplete: 'off', oninput: onInput });
	}
	function select(options, value, onChange) {
		var s = el('select', { class: 'swp-input', onchange: onChange });
		options.forEach(function (o) {
			var opt = el('option', { value: o.value, text: o.label });
			if (String(o.value) === String(value)) opt.selected = true;
			s.appendChild(opt);
		});
		return s;
	}
	function row(label, value, strong) {
		return el('div', { class: 'swp-row' + (strong ? ' swp-row-strong' : '') }, [el('span', { text: label }), el('span', { class: 'swp-num', text: value })]);
	}
	function checked(calc) {
		return calc.verifiedAt ? t('checked', 'Rates checked') + ' ' + new Date(calc.verifiedAt + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
	}

	/* ── Widgets ─────────────────────────────────────────────────────────── */

	// Each widget gets {calc, root, opts} and draws a form + a live result.
	var WIDGETS = {
		'income-tax': function (calc, ui, opts) {
			var cfg = calc.rules;
			var state = { gross: opts.gross || cfg.defaultGross || (cfg.period === 'year' ? 600000 : 50000), period: cfg.period || 'month', extra: {} };
			var extras = cfg.inputs || [];
			var result = el('div', { class: 'swp-result', 'aria-live': 'polite' });
			var periodOpts = [{ value: 'month', label: t('monthly', 'Monthly') }, { value: 'year', label: t('yearly', 'Yearly') }];
			ui.form.appendChild(field(t('grossPay', 'Gross pay') + ' (' + calc.currency + ')', numberInput(state.gross, function (e) { state.gross = e.target.value; draw(); })));
			ui.form.appendChild(field(t('period', 'Pay period'), select(periodOpts, state.period, function (e) { state.period = e.target.value; draw(); })));
			if (extras.length) {
				var more = el('details', { class: 'swp-more' }, [el('summary', { text: t('moreOptions', 'More options') })]);
				extras.forEach(function (x) {
					more.appendChild(field(x.label, numberInput('', function (e) { state.extra[x.key] = e.target.value; draw(); }), x.help || t('autoHint', 'Leave blank to estimate from gross pay.')));
				});
				ui.form.appendChild(more);
			}
			ui.body.appendChild(result);
			function draw() {
				var g = num(state.gross);
				result.innerHTML = '';
				if (!isFinite(g)) { result.appendChild(el('p', { class: 'swp-muted', text: t('enterAmount', 'Enter an amount, e.g. 50000 or 50k.') })); return; }
				var k = state.period === cfg.period ? 1 : state.period === 'year' ? 1 / 12 : 12;
				var scale = cfg.defaultGross ? (g * k) / cfg.defaultGross : 1;
				var extra = {};
				extras.forEach(function (x) {
					var v = num(state.extra[x.key]);
					extra[x.key] = isFinite(v) ? v * k : (x.default || 0) * scale;
				});
				var r = incomeTax(cfg, g * k, extra);
				var back = 1 / k;
				var per = state.period === 'year' ? t('perYear', 'a year') : t('perMonth', 'a month');
				result.appendChild(el('div', { class: 'swp-big' }, [el('span', { class: 'swp-big-label', text: t('takeHome', 'Take-home pay') + ' ' + per }), el('span', { class: 'swp-big-num', text: money(calc.currency, r.net * back) })]));
				var list = el('div', { class: 'swp-rows' });
				list.appendChild(row(t('gross', 'Gross pay'), money(calc.currency, r.gross * back)));
				r.deductions.forEach(function (d) { if (d.amount > 0) list.appendChild(row(d.label, '−' + money(calc.currency, d.amount * back))); });
				list.appendChild(row(t('incomeTax', 'Income tax (PAYE)'), '−' + money(calc.currency, r.tax * back)));
				list.appendChild(row(t('takeHome', 'Take-home pay'), money(calc.currency, r.net * back), true));
				result.appendChild(list);
				result.appendChild(el('p', { class: 'swp-chips' }, [
					el('span', { class: 'swp-chip', text: t('effective', 'Effective tax rate') + ' ' + pct(r.effectiveRate) }),
					el('span', { class: 'swp-chip', text: t('marginal', 'Marginal rate') + ' ' + pct(r.marginalRate) }),
				]));
			}
			draw();
		},

		tariff: function (calc, ui, opts) {
			var cfg = calc.rules;
			var top = cfg.rows[cfg.rows.length - 1].max;
			var state = { amount: opts.amount || cfg.defaultAmount || 1000 };
			var result = el('div', { class: 'swp-result', 'aria-live': 'polite' });
			ui.form.appendChild(field(t('amount', 'Amount') + ' (' + calc.currency + ')', numberInput(state.amount, function (e) { state.amount = e.target.value; draw(); }), top ? t('upTo', 'Tariff covers up to') + ' ' + money(calc.currency, top) : ''));
			ui.body.appendChild(result);
			function draw() {
				var a = num(state.amount);
				result.innerHTML = '';
				if (!isFinite(a)) { result.appendChild(el('p', { class: 'swp-muted', text: t('enterAmount', 'Enter an amount, e.g. 50000 or 50k.') })); return; }
				var r = tariff(cfg, a);
				if (r.outOfRange) { result.appendChild(el('p', { class: 'swp-muted', text: t('outOfRange', 'That amount is outside this tariff.') })); return; }
				var list = el('div', { class: 'swp-rows' });
				r.fees.forEach(function (f) {
					list.appendChild(row(f.label, f.fee === null ? t('notAvailable', 'Not available') : f.fee === 0 ? t('free', 'Free') : money(calc.currency, f.fee)));
				});
				result.appendChild(list);
			}
			draw();
		},

		'bank-fees': function (calc, ui, opts) {
			var cfg = calc.rules;
			var state = { amount: opts.amount || cfg.defaultAmount || 10000, bank: opts.bank || cfg.defaultBank || cfg.banks[0].key };
			var result = el('div', { class: 'swp-result', 'aria-live': 'polite' });
			ui.form.appendChild(field(t('amount', 'Amount') + ' (' + calc.currency + ')', numberInput(state.amount, function (e) { state.amount = e.target.value; draw(); })));
			ui.form.appendChild(field(t('bank', 'Your bank'), select(cfg.banks.map(function (b) { return { value: b.key, label: b.name }; }), state.bank, function (e) { state.bank = e.target.value; draw(); })));
			ui.body.appendChild(result);
			function draw() {
				var a = num(state.amount);
				result.innerHTML = '';
				if (!isFinite(a)) { result.appendChild(el('p', { class: 'swp-muted', text: t('enterAmount', 'Enter an amount, e.g. 50000 or 50k.') })); return; }
				var r = bankFees(cfg, state.bank, a);
				result.appendChild(el('div', { class: 'swp-big' }, [el('span', { class: 'swp-big-label', text: r.bank.name }), el('span', { class: 'swp-big-num', text: r.bank.outOfRange ? '—' : money(calc.currency, r.bank.total) })]));
				var list = el('div', { class: 'swp-rows' });
				r.ranked.slice(0, 5).forEach(function (b, i) { list.appendChild(row((i === 0 ? '★ ' : '') + b.name, money(calc.currency, b.total), i === 0)); });
				result.appendChild(el('p', { class: 'swp-sub', text: t('cheapest', 'Cheapest banks for this amount') }));
				result.appendChild(list);
			}
			draw();
		},

		loan: function (calc, ui, opts) {
			var cfg = calc.rules;
			var state = { principal: opts.amount || cfg.defaultAmount || 1000000, rate: opts.rate || cfg.defaultRate, months: opts.months || cfg.defaultTermMonths || 12 };
			var result = el('div', { class: 'swp-result', 'aria-live': 'polite' });
			ui.form.appendChild(field(t('loanAmount', 'Loan amount') + ' (' + calc.currency + ')', numberInput(state.principal, function (e) { state.principal = e.target.value; draw(); })));
			ui.form.appendChild(field(t('rate', 'Interest rate (% a year)'), numberInput(state.rate, function (e) { state.rate = e.target.value; draw(); })));
			ui.form.appendChild(field(t('months', 'Months'), numberInput(state.months, function (e) { state.months = e.target.value; draw(); })));
			ui.body.appendChild(result);
			function draw() {
				var p = num(state.principal), r = num(state.rate), m = Math.round(num(state.months));
				result.innerHTML = '';
				if (!isFinite(p) || !isFinite(r) || !(m > 0)) { result.appendChild(el('p', { class: 'swp-muted', text: t('enterAll', 'Fill in all three fields.') })); return; }
				var x = loan(cfg, p, r, Math.min(m, cfg.maxTermMonths || 600));
				result.appendChild(el('div', { class: 'swp-big' }, [el('span', { class: 'swp-big-label', text: t('monthly', 'Monthly') }), el('span', { class: 'swp-big-num', text: money(calc.currency, x.payment) })]));
				var list = el('div', { class: 'swp-rows' });
				list.appendChild(row(t('interest', 'Total interest'), money(calc.currency, x.totalInterest)));
				if (x.fees) list.appendChild(row(t('fees', 'Fees'), money(calc.currency, x.fees)));
				list.appendChild(row(t('totalCost', 'Total cost'), money(calc.currency, x.totalCost), true));
				result.appendChild(list);
			}
			draw();
		},

		savings: function (calc, ui, opts) {
			var cfg = calc.rules;
			var d = cfg.defaults || {};
			var state = { principal: opts.amount || d.principal || 0, monthly: opts.monthly || d.monthly || 0, years: opts.years || d.years || 5, rate: opts.rate || cfg.defaultRate || 10 };
			var result = el('div', { class: 'swp-result', 'aria-live': 'polite' });
			[['principal', t('start', 'Starting amount') + ' (' + calc.currency + ')'], ['monthly', t('topUp', 'Monthly top-up') + ' (' + calc.currency + ')'], ['years', t('years', 'Years')], ['rate', t('rate', 'Interest rate (% a year)')]].forEach(function (f) {
				ui.form.appendChild(field(f[1], numberInput(state[f[0]], function (e) { state[f[0]] = e.target.value; draw(); })));
			});
			if (cfg.funds && cfg.funds.length) {
				ui.form.appendChild(field(t('fund', 'Or pick a fund'), select([{ value: '', label: '—' }].concat(cfg.funds.map(function (f) { return { value: f.rate, label: f.name + ' (' + f.rate + '%)' }; })), '', function (e) {
					if (e.target.value) { state.rate = e.target.value; ui.form.querySelectorAll('input')[3].value = e.target.value; draw(); }
				})));
			}
			ui.body.appendChild(result);
			function draw() {
				var p = num(state.principal), m = num(state.monthly), y = num(state.years), r = num(state.rate);
				result.innerHTML = '';
				if (![p, m, y, r].every(isFinite) || y <= 0) { result.appendChild(el('p', { class: 'swp-muted', text: t('enterAll', 'Fill in all the fields.') })); return; }
				var x = savings(cfg, p, m, Math.min(y, 60), r);
				result.appendChild(el('div', { class: 'swp-big' }, [el('span', { class: 'swp-big-label', text: t('after', 'After') + ' ' + y + ' ' + t('yearsShort', 'years') }), el('span', { class: 'swp-big-num', text: money(calc.currency, x.balance) })]));
				var list = el('div', { class: 'swp-rows' });
				list.appendChild(row(t('paidIn', 'You paid in'), money(calc.currency, x.contributed)));
				list.appendChild(row(t('earned', 'Interest earned'), money(calc.currency, x.earnings), true));
				if (x.taxPaid) list.appendChild(row(t('tax', 'Tax withheld'), money(calc.currency, x.taxPaid)));
				result.appendChild(list);
			}
			draw();
		},

		dividend: function (calc, ui, opts) {
			var cfg = calc.rules;
			var d = cfg.defaults || {};
			var state = { shares: opts.shares || d.shares || 50000, deposits: opts.deposits || d.deposits || 200000 };
			var result = el('div', { class: 'swp-result', 'aria-live': 'polite' });
			ui.form.appendChild(field(t('shares', 'Share capital') + ' (' + calc.currency + ')', numberInput(state.shares, function (e) { state.shares = e.target.value; draw(); })));
			ui.form.appendChild(field(t('deposits', 'Deposits') + ' (' + calc.currency + ')', numberInput(state.deposits, function (e) { state.deposits = e.target.value; draw(); })));
			ui.body.appendChild(result);
			function draw() {
				var s = num(state.shares), dep = num(state.deposits);
				result.innerHTML = '';
				if (!isFinite(s) || !isFinite(dep)) { result.appendChild(el('p', { class: 'swp-muted', text: t('enterAll', 'Fill in both fields.') })); return; }
				var list = el('div', { class: 'swp-rows' });
				dividend(cfg, s, dep).slice(0, 8).forEach(function (x, i) {
					list.appendChild(row(x.name + ' (' + x.dividend + '% / ' + x.interest + '%)', money(calc.currency, x.net), i === 0));
				});
				result.appendChild(el('p', { class: 'swp-sub', text: t('afterTax', 'Yearly payout after tax, best first') }));
				result.appendChild(list);
			}
			draw();
		},
	};

	/* ── Mounting ────────────────────────────────────────────────────────── */

	function mount(root) {
		if (root.getAttribute('data-swp-ready')) return;
		root.setAttribute('data-swp-ready', '1');
		var opts = {};
		try { opts = JSON.parse(root.getAttribute('data-swp') || '{}'); } catch (e) { opts = {}; }
		var slugs = opts.slugs || [opts.slug];
		var calcs = slugs.map(function (s) { return DATA.calculators[s]; }).filter(Boolean);
		var shell = root.querySelector('.swp-shell');
		if (!calcs.length || !shell) return;

		var current = calcs.filter(function (c) { return c.country === opts.country; })[0] || calcs[0];
		var head = el('div', { class: 'swp-head' });
		var form = el('div', { class: 'swp-form' });
		var body = el('div', { class: 'swp-body' });
		var foot = el('div', { class: 'swp-foot' });
		shell.innerHTML = '';
		shell.appendChild(head);
		shell.appendChild(form);
		shell.appendChild(body);
		shell.appendChild(foot);

		function render() {
			head.innerHTML = '';
			form.innerHTML = '';
			body.innerHTML = '';
			foot.innerHTML = '';
			head.appendChild(el('h3', { class: 'swp-title', text: opts.title || current.name }));
			if (calcs.length > 1) {
				var choices = calcs.map(function (c) { return { value: c.slug, label: c.countryName || c.name }; });
				form.appendChild(field(t('country', 'Country'), select(choices, current.slug, function (e) {
					current = DATA.calculators[e.target.value];
					render();
				})));
			}
			var widget = WIDGETS[current.type];
			if (widget) widget(current, { form: form, body: body }, opts);
			var bits = [checked(current)];
			foot.appendChild(el('span', { text: bits.filter(Boolean).join(' · ') }));
			if (current.sources && current.sources.length) {
				var src = el('details', { class: 'swp-sources' }, [el('summary', { text: t('sources', 'Sources') })]);
				var ul = el('ul');
				current.sources.slice(0, 6).forEach(function (s) { ul.appendChild(el('li', {}, [el('a', { href: s.url, target: '_blank', rel: 'noopener nofollow', text: s.name })])); });
				src.appendChild(ul);
				if (current.caveat) src.appendChild(el('p', { class: 'swp-muted', text: current.caveat }));
				foot.appendChild(src);
			}
			if (DATA.credit) {
				foot.appendChild(el('a', { class: 'swp-credit', href: current.url, target: '_blank', rel: 'noopener', text: t('credit', 'Data: Mulabase') }));
			}
		}
		render();
	}

	function init(scope) {
		var nodes = (scope || document).querySelectorAll('.swp-widget[data-swp]');
		for (var i = 0; i < nodes.length; i++) mount(nodes[i]);
	}

	window.MulabaseWidgets = { init: init, engines: { incomeTax: incomeTax, tariff: tariff, bankFees: bankFees, loan: loan, savings: savings, dividend: dividend } };
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(); });
	else init();

	// In the block editor and the settings preview, widgets arrive after load.
	if (DATA.editor && window.MutationObserver) {
		new MutationObserver(function () { init(); }).observe(document.documentElement, { childList: true, subtree: true });
	}
})();
