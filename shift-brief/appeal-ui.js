'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const times = ['closeAt', 'returnedAt', 'firstAgentAt'];
  const facts = ['customerGreeted', 'differentAgent', 'previousAgentSaidGoodbye', 'transferred'];
  const outcomes = {
    required: ['По учебному правилу приветствие требовалось', 'Снижение за отсутствие приветствия не противоречит этому правилу.'],
    not_required: ['По учебному правилу приветствие не требовалось', 'Если баллы сняли за отсутствие приветствия, сверьте цитату и факты перед копированием.'],
    review: ['Нужно уточнение', 'Уточните отмеченные факты или применимую редакцию. До этого черновик не формируется.']
  };
  const minuteFormat = new Intl.NumberFormat('ru', { maximumFractionDigits: 3 });
  const form = byId('appeal-form');
  let row = '';

  for (const key of facts) {
    const select = byId(key);
    select.add(new Option('Неизвестно', '', true, true));
    select.add(new Option('Да', 'yes'));
    select.add(new Option('Нет', 'no'));
  }

  function clearResult() {
    row = '';
    byId('outcome').hidden = true;
    byId('export').hidden = true;
    byId('reviewed').checked = false;
    byId('copy').disabled = true;
    byId('preview').value = '';
    byId('copy-status').textContent = '';
    byId('clipboard-fallback').hidden = true;
    byId('clipboard-fallback').value = '';
  }

  function normalizeCell(value) {
    return String(value).replace(/[\t\r\n]/g, ' ').trim();
  }

  function evaluate() {
    clearResult();
    const input = { project: 'demo-support' };
    for (const key of times) input[key] = byId(key).value.trim();
    for (const key of facts) {
      const value = byId(key).value;
      input[key] = value === '' ? null : value === 'yes';
    }

    const result = window.RuleShiftAppeals?.evaluateGreeting(input) || {
      status: 'review', reasons: ['Не удалось загрузить учебное правило. Обновите страницу.']
    };
    const { status, intervals, evidence, reasons } = result;
    const [heading, next] = outcomes[status] || outcomes.review;
    byId('decision').textContent = heading;
    byId('decision').dataset.status = status;
    const fault = byId('qa-fault').value;
    const disagrees = (status === 'not_required' && fault === 'missing') ||
      (status === 'required' && fault === 'unnecessary');
    byId('next').textContent = status === 'review' ? next : disagrees
      ? 'Описанная причина снижения расходится с учебным правилом. Сверьте цитату и факты перед копированием.'
      : fault ? 'По указанной причине снижения черновик не формируется.'
      : 'Укажите причину снижения, чтобы проверить, есть ли основание для черновика.';
    byId('timing').hidden = !intervals;
    if (intervals) {
      byId('return-min').textContent = Number.isFinite(intervals.returnMinutes) ? minuteFormat.format(intervals.returnMinutes) + ' мин' : 'Не рассчитано';
      byId('agent-min').textContent = Number.isFinite(intervals.agentMinutes) ? minuteFormat.format(intervals.agentMinutes) + ' мин' : 'Не рассчитано';
    }
    const reasonList = byId('reasons');
    reasonList.replaceChildren();
    for (const reason of reasons || []) {
      const li = document.createElement('li');
      li.textContent = reason;
      reasonList.append(li);
    }
    reasonList.hidden = !reasonList.children.length;
    byId('evidence').hidden = !evidence;
    if (evidence) {
      byId('source').textContent = [evidence.source, evidence.version && 'редакция ' + evidence.version].filter(Boolean).join(' · ');
      byId('quote').textContent = evidence.quote || '';
      const shortDate = value => value?.slice(0, 10)?.split('-').reverse().join('.');
      byId('effective').textContent = evidence.effectiveFrom
        ? 'Учебная версия действует с ' + shortDate(evidence.effectiveFrom) +
          (evidence.effectiveTo ? ' до ' + shortDate(evidence.effectiveTo) : '') : '';
    }
    if (disagrees && evidence?.quote && intervals) {
      const criterion = 'Повторное приветствие';
      const faultText = fault === 'missing' ? 'отсутствие повторного приветствия' : 'повторное приветствие';
      const explanation = 'Учебный пример. Прошу пересмотреть снижение за ' + faultText + '. ' +
        'Клиент вернулся через ' + minuteFormat.format(intervals.returnMinutes) + ' мин после закрытия. Оператор ответил через ' +
        minuteFormat.format(intervals.agentMinutes) + ' мин после закрытия. ' +
        (reasons || []).join(' ') + ' Учебное основание · ' +
        [evidence.source, evidence.version && 'редакция ' + evidence.version].filter(Boolean).join(', ') +
        '. «' + evidence.quote + '»';
      byId('preview').value = normalizeCell(explanation);
      row = ['', '', '', '', criterion, explanation].map(normalizeCell).join('\t');
      byId('export').hidden = false;
    }
    byId('outcome').hidden = false;
    byId('outcome').focus();
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    evaluate();
  });
  form.addEventListener('reset', clearResult);
  form.addEventListener('input', clearResult);
  form.querySelectorAll('[data-example]').forEach(button => button.addEventListener('click', () => {
    const type = button.dataset.example;
    const long = type === 'long';
    byId('closeAt').value = '2026-12-15T10:00+03:00';
    byId('returnedAt').value = type === 'review' ? '2026-12-15T10:29+03:00' : '2026-12-15T10:05+03:00';
    byId('firstAgentAt').value = type === 'review' ? '2026-12-15T10:31+03:00' : '2026-12-15T10:06+03:00';
    for (const key of facts) byId(key).value = 'no';
    if (long) byId('customerGreeted').value = 'yes';
    byId('qa-fault').value = 'missing';
    evaluate();
  }));

  byId('reviewed').addEventListener('change', () => {
    const allowed = Boolean(row && byId('reviewed').checked);
    byId('copy').disabled = !allowed;
    if (!allowed) {
      byId('clipboard-fallback').value = '';
      byId('clipboard-fallback').hidden = true;
      byId('copy-status').textContent = '';
    }
  });
  byId('copy').addEventListener('click', async () => {
    if (!row || !byId('reviewed').checked) return;
    const originalRow = row;
    try {
      await navigator.clipboard.writeText(originalRow);
      if (originalRow === row && byId('reviewed').checked) {
        byId('copy-status').textContent = 'Строка скопирована. Вставьте её как значения или обычный текст.';
      }
    } catch {
      if (originalRow !== row || !byId('reviewed').checked) return;
      const fallback = byId('clipboard-fallback');
      fallback.value = originalRow;
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
      byId('copy-status').textContent = 'Автоматическое копирование недоступно. Скопируйте выделенную строку вручную.';
    }
  });
})();
