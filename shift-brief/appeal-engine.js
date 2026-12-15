(function (root) {
  'use strict';

  const DEMO_RULES = Object.freeze([Object.freeze({
    project: 'demo-support',
    version: 'Демо 1.0',
    source: 'Вымышленная памятка QA. Повторное приветствие',
    quote: 'При повторном обращении менее чем через 30 минут нужно поздороваться, если клиент поздоровался, предыдущий сотрудник был другим и попрощался или чат перевели. В остальных случаях внутри этого интервала повторное приветствие не требуется.',
    effectiveFrom: '2026-01-01T00:00:00Z',
    effectiveTo: null,
    thresholdMinutes: 30,
    outsideWindow: null,
  })]);

  const minute = 60_000;
  const nonempty = (value) => typeof value === 'string' && value.trim() !== '';

  function parseTime(value) {
    if (typeof value !== 'string') return NaN;
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
    if (!m || m[7] === '-00:00' || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[4] > 23 || +m[5] > 59 || +(m[6] ?? 0) > 59) return NaN;
    const d = new Date(0);
    d.setUTCFullYear(+m[1], +m[2], 0);
    if (+m[3] > d.getUTCDate()) return NaN;
    return Date.parse(value);
  }

  function evaluateGreeting(input = {}, rules = DEMO_RULES) {
    let intervals = null;
    let evidence = null;
    const result = (status, ...reasons) => ({status, reasons, evidence, intervals});
    const review = (...reasons) => result('review', ...reasons);
    if (!input || !nonempty(input.project)) return review('Укажи проект, к которому относится чат.');
    const close = parseTime(input.closeAt);
    const returned = parseTime(input.returnedAt);
    const first = parseTime(input.firstAgentAt);
    if (![close, returned, first].every(Number.isFinite)) {
      return review('Нужны точные дата и время закрытия, возврата клиента и первого ответа оператора. В каждом времени укажи часовой пояс.');
    }
    if (close > returned || returned > first) return review('События идут не по порядку. Сверь время закрытия, возврата и ответа.');
    const returnElapsed = returned - close;
    const agentElapsed = first - close;
    intervals = {returnMinutes: returnElapsed / minute, agentMinutes: agentElapsed / minute};
    const versions = Array.isArray(rules) ? rules.filter((rule) => rule && rule.project === input.project) : [];
    if (versions.length === 0) return review('Для этого проекта нет подходящего источника.');
    const dated = versions.map((rule) => ({
      rule,
      start: parseTime(rule.effectiveFrom),
      end: rule.effectiveTo == null ? Infinity : parseTime(rule.effectiveTo),
    }));
    if (dated.some(({start, end}) => !Number.isFinite(start) || !(end > start))) {
      return review('У одной из версий не подтверждены даты действия.');
    }
    const relevant = dated.filter(({start, end}) => start <= first && end > close);
    if (relevant.length !== 1 || relevant[0].start > close || relevant[0].end <= first) {
      return review('Не удалось подобрать одну версию правила на весь интервал. Сверь даты действия и переходные условия.');
    }
    const {rule} = relevant[0];
    if (![rule.version, rule.source, rule.quote].every(nonempty) || !Number.isFinite(rule.thresholdMinutes) || rule.thresholdMinutes <= 0) {
      return review('У версии не подтверждены источник, цитата или порог времени.');
    }
    evidence = {
      source: rule.source, version: rule.version, quote: rule.quote, project: rule.project,
      effectiveFrom: rule.effectiveFrom, effectiveTo: rule.effectiveTo ?? null,
      thresholdMinutes: rule.thresholdMinutes,
    };
    const threshold = rule.thresholdMinutes * minute;
    if (returnElapsed === threshold || agentElapsed === threshold) {
      return review('Один из интервалов ровно на границе правила. Уточни, включается ли это время в порог.');
    }

    const {customerGreeted, differentAgent, previousAgentSaidGoodbye, transferred} = input;
    if (![customerGreeted, differentAgent, previousAgentSaidGoodbye, transferred].every((value) => typeof value === 'boolean')) {
      return review('Не хватает сведений о приветствии клиента, предыдущем сотруднике или переводе чата.');
    }
    const conditions = [
      [customerGreeted, 'Клиент поздоровался.'],
      [differentAgent && previousAgentSaidGoodbye, 'Предыдущий сотрудник был другим и попрощался.'],
      [transferred, 'Чат перевели.'],
    ];
    const active = conditions.filter(([condition]) => condition).map(([, reason]) => reason);
    const inside = active.length ? 'required' : 'not_required';
    const outside = ['required', 'not_required'].includes(rule.outsideWindow) ? rule.outsideWindow : 'review';
    const timings = [returnElapsed, agentElapsed].map((elapsed) => elapsed < threshold ? inside : outside);

    if (timings[0] !== timings[1]) {
      return review('От закрытия до возврата и до первого ответа получаются разные выводы. Уточни, какой интервал применяется.');
    }
    if (timings[0] === 'review') {
      return review('За пределами порога нет подтверждённого вывода. Сверь, что говорит источник.');
    }
    if (returnElapsed > threshold || agentElapsed > threshold) {
      return result(timings[0], 'Вывод подтверждён настроенным правилом за пределами порога.');
    }
    return inside === 'required'
      ? result(inside, ...active)
      : result(inside, 'Ни одно из условий повторного приветствия не сработало.');
  }

  const api = Object.freeze({DEMO_RULES, evaluateGreeting});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RuleShiftAppeals = api;
})(globalThis);
