/**
 * Mulabase blocks for the block editor. Plain JavaScript (no build step):
 * settings live in the sidebar, the preview is the real server-rendered widget.
 */
(function (wp) {
	'use strict';
	if (!wp || !wp.blocks) return;

	var el = wp.element.createElement;
	var __ = wp.i18n.__;
	var InspectorControls = wp.blockEditor.InspectorControls;
	var useBlockProps = wp.blockEditor.useBlockProps;
	var PanelBody = wp.components.PanelBody;
	var SelectControl = wp.components.SelectControl;
	var TextControl = wp.components.TextControl;
	var ServerSideRender = wp.serverSideRender;
	var D = window.MulabaseEditor || { paye: [], tariff: [], calculators: [], countries: {} };

	// The S mark, drawn inline so the block inserter shows it.
	var icon = el('svg', { viewBox: '0 0 32 32', xmlns: 'http://www.w3.org/2000/svg' },
		el('rect', { width: 32, height: 32, rx: 9, fill: '#FFEC3D' }),
		el('circle', { cx: 16, cy: 16, r: 11.5, fill: '#0B3B2C' }),
		el('path', { d: 'M10.2 21v-6c0-1.9 1.3-3.2 2.9-3.2s2.9 1.3 2.9 3.2v6M16 15c0-1.9 1.3-3.2 2.9-3.2s2.9 1.3 2.9 3.2v6', fill: 'none', stroke: '#FFEC3D', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' })
	);

	var withDefault = function (list, label) {
		return [{ value: '', label: label || __('Site default', 'mulabase') }].concat(list);
	};

	function control(type, props, key, label, help) {
		var a = props.attributes;
		var set = function (v) { var o = {}; o[key] = v; props.setAttributes(o); };
		if (type === 'text') return el(TextControl, { key: key, label: label, help: help, value: a[key] || '', onChange: set, __nextHasNoMarginBottom: true });
		return el(SelectControl, { key: key, label: label, help: help, value: a[key] || '', options: type, onChange: set, __nextHasNoMarginBottom: true });
	}

	function define(name, title, description, keywords, fields) {
		wp.blocks.registerBlockType('mulabase/' + name, {
			apiVersion: 3,
			title: title,
			description: description,
			category: 'widgets',
			icon: icon,
			keywords: keywords,
			supports: { html: false, align: ['wide', 'full'] },
			edit: function (props) {
				return el('div', useBlockProps(),
					el(InspectorControls, {}, el(PanelBody, { title: __('Settings', 'mulabase'), initialOpen: true }, fields(props))),
					el(ServerSideRender, { block: 'mulabase/' + name, attributes: props.attributes })
				);
			},
			save: function () { return null; },
		});
	}

	define('take-home', __('Take-home pay calculator', 'mulabase'),
		__('Net pay after PAYE and payroll deductions for 12 African countries. Updates itself when tax rules change.', 'mulabase'),
		['paye', 'salary', 'tax', 'net pay', 'kenya', 'nigeria'],
		function (p) {
			return [
				control(withDefault([{ value: 'all', label: __('All countries (visitor picks)', 'mulabase') }].concat(D.paye)), p, 'country', __('Country', 'mulabase')),
				control('text', p, 'gross', __('Starting gross pay', 'mulabase'), __('Optional, e.g. 50000 or 50k.', 'mulabase')),
				control('text', p, 'title', __('Title', 'mulabase')),
			];
		});

	define('mobile-money', __('Mobile money fee calculator', 'mulabase'),
		__('What it costs to send or withdraw with M-Pesa, MTN MoMo, Airtel Money, EcoCash and more.', 'mulabase'),
		['m-pesa', 'mpesa', 'charges', 'fees', 'momo', 'airtel'],
		function (p) {
			return [
				control(withDefault([{ value: 'all', label: __('All countries (visitor picks)', 'mulabase') }].concat(D.tariff)), p, 'country', __('Country', 'mulabase')),
				control('text', p, 'amount', __('Starting amount', 'mulabase')),
				control('text', p, 'title', __('Title', 'mulabase')),
			];
		});

	define('fee-table', __('Mobile money fee table', 'mulabase'),
		__('The full tariff table, band by band. It updates itself when the provider changes prices.', 'mulabase'),
		['m-pesa', 'tariff', 'charges table', 'fees'],
		function (p) {
			return [
				control(withDefault(D.tariff), p, 'country', __('Country', 'mulabase')),
				control('text', p, 'columns', __('Columns', 'mulabase'), __('Optional: transaction keys to show, comma separated. Leave blank for all.', 'mulabase')),
				control('text', p, 'title', __('Title', 'mulabase')),
			];
		});

	define('rates', __('Central bank rates and inflation', 'mulabase'),
		__('Policy rates and inflation with the direction of change and official sources.', 'mulabase'),
		['interest rate', 'inflation', 'cbr', 'central bank'],
		function (p) {
			return [
				control('text', p, 'countries', __('Countries', 'mulabase'), __('Codes or names, comma separated (ke, ug, tz). Blank = all.', 'mulabase')),
				control([
					{ value: 'policy-rate,inflation', label: __('Policy rate and inflation', 'mulabase') },
					{ value: 'policy-rate', label: __('Policy rate only', 'mulabase') },
					{ value: 'inflation', label: __('Inflation only', 'mulabase') },
				], p, 'indicators', __('Show', 'mulabase')),
				control('text', p, 'title', __('Title', 'mulabase')),
			];
		});

	define('calculator', __('Mulabase calculator', 'mulabase'),
		__('Any Mulabase calculator: loans, mortgages, savings and money market funds, SACCO dividends, PesaLink fees.', 'mulabase'),
		['loan', 'mortgage', 'savings', 'sacco', 'pesalink', 'money market'],
		function (p) {
			return [
				control(withDefault(D.calculators, __('Choose a calculator', 'mulabase')), p, 'slug', __('Calculator', 'mulabase')),
				control('text', p, 'title', __('Title', 'mulabase')),
			];
		});

})(window.wp);
