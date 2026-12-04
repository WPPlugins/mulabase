/**
 * Mulabase settings screen: builds the shortcode from the controls and
 * shows a live preview rendered by the plugin itself.
 */
(function () {
	'use strict';
	var C = window.MulabaseAdmin || {};
	var root = document.getElementById('spw-controls');
	if (!root) return;
	var codeEl = document.getElementById('spw-shortcode');
	var box = document.getElementById('spw-preview-box');
	var copyBtn = document.getElementById('spw-copy');
	var timer = null;

	function visible(label, tag) {
		var f = label.getAttribute('data-for');
		return !f || f.split(' ').indexOf(tag) !== -1;
	}

	function state() {
		var tag = root.querySelector('[data-k="tag"]').value;
		var out = { tag: tag };
		root.querySelectorAll('label[data-for]').forEach(function (label) {
			var show = visible(label, tag);
			label.hidden = !show;
			if (!show) return;
			var input = label.querySelector('[data-k]');
			if (input && input.value.trim() !== '') out[input.getAttribute('data-k')] = input.value.trim();
		});
		if (tag === 'mulabase_value') {
			out.type = 'fee';
			if (!out.amount) out.amount = '2500';
		}
		return out;
	}

	function shortcode(s) {
		var parts = ['[' + s.tag];
		Object.keys(s).forEach(function (k) {
			if (k === 'tag') return;
			parts.push(k + '="' + String(s[k]).replace(/"/g, '') + '"');
		});
		return parts.join(' ') + ']';
	}

	function preview(s) {
		var body = new FormData();
		body.append('action', 'mulabase_preview');
		body.append('_ajax_nonce', C.nonce);
		Object.keys(s).forEach(function (k) { body.append(k, s[k]); });
		box.classList.add('is-loading');
		fetch(C.ajax, { method: 'POST', body: body, credentials: 'same-origin' })
			.then(function (r) { return r.json(); })
			.then(function (r) {
				box.classList.remove('is-loading');
				var html = r && r.success ? r.data.html : '';
				if (s.tag === 'mulabase_value' && html) {
					html = '<p class="spw-sentence">' + (C.feeFor || 'Fee for') + ' ' + (s.amount || '2500') + ': ' + html + '</p>';
				}
				box.innerHTML = html || '<p class="spw-empty">Nothing to show for these settings.</p>';
				if (window.MulabaseWidgets) window.MulabaseWidgets.init(box);
			})
			.catch(function () { box.classList.remove('is-loading'); });
	}

	function update() {
		var s = state();
		codeEl.textContent = shortcode(s);
		clearTimeout(timer);
		timer = setTimeout(function () { preview(s); }, 250);
	}

	root.addEventListener('input', update);
	root.addEventListener('change', update);
	copyBtn.addEventListener('click', function () {
		var text = codeEl.textContent;
		var done = function () {
			copyBtn.textContent = C.copied || 'Copied';
			setTimeout(function () { copyBtn.textContent = C.copy || 'Copy'; }, 1500);
		};
		if (navigator.clipboard) navigator.clipboard.writeText(text).then(done);
		else {
			var range = document.createRange();
			range.selectNodeContents(codeEl);
			window.getSelection().removeAllRanges();
			window.getSelection().addRange(range);
			document.execCommand('copy');
			done();
		}
	});
	update();
})();
