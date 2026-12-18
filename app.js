(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     Helpers (ES5 only)
     ------------------------------------------------------------------------ */

  function byId(id) {
    return document.getElementById(id);
  }

  function each(list, fn) {
    var i;
    for (i = 0; i < list.length; i++) {
      fn(list[i], i);
    }
  }

  function queryAll(selector) {
    return document.querySelectorAll(selector);
  }

  function trim(value) {
    if (value === null || typeof value === 'undefined') {
      return '';
    }
    return String(value).replace(/^\s+|\s+$/g, '');
  }

  function addClass(el, name) {
    var current;
    if (!el) {
      return;
    }
    current = ' ' + el.className + ' ';
    if (current.indexOf(' ' + name + ' ') === -1) {
      el.className = trim(el.className + ' ' + name);
    }
  }

  function removeClass(el, name) {
    var current;
    var pattern;
    if (!el) {
      return;
    }
    current = ' ' + el.className + ' ';
    pattern = ' ' + name + ' ';
    while (current.indexOf(pattern) !== -1) {
      current = current.replace(pattern, ' ');
    }
    el.className = trim(current);
  }

  function hasClass(el, name) {
    if (!el) {
      return false;
    }
    return (' ' + el.className + ' ').indexOf(' ' + name + ' ') !== -1;
  }

  function on(el, eventName, handler) {
    if (el && el.addEventListener) {
      el.addEventListener(eventName, handler, false);
    }
  }

  function setTextAll(selector, text) {
    var nodes = queryAll(selector);
    var i;
    for (i = 0; i < nodes.length; i++) {
      nodes[i].textContent = text;
    }
  }

  function pad2(number) {
    var n = Math.floor(number);
    return n < 10 ? '0' + n : String(n);
  }

  function containsAny(text, words) {
    var i;
    for (i = 0; i < words.length; i++) {
      if (text.indexOf(words[i]) !== -1) {
        return true;
      }
    }
    return false;
  }

  function normalizeText(value) {
    var text = String(value === null || typeof value === 'undefined' ? '' : value);
    text = text.replace(/[\uFF10-\uFF19]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    });
    text = text.replace(/[\uFF21-\uFF3A\uFF41-\uFF5A]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    });
    return trim(text);
  }

  function storageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (e) {
      return false;
    }
  }

  function storageRemove(key) {
    try {
      window.localStorage.removeItem(key);
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------------------------------------------------
     Storage keys & state
     ------------------------------------------------------------------------ */

  var STORAGE_KEYS = {
    theme: 'dtabDeskAi.theme',
    geminiKey: 'dtabDeskAi.geminiKey',
    geminiModel: 'dtabDeskAi.geminiModel',
    tts: 'dtabDeskAi.tts',
    dim: 'dtabDeskAi.dim',
    weather: 'dtabDeskAi.weather',
    volume: 'dtabDeskAi.volume'
  };

  var WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=35.33&longitude=139.40&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTokyo';
  /* 旧Androidで直接のOpen-Meteoが失敗したときの予備（中継→wttr.in→気象庁） */
  var WEATHER_RELAYS = [
    'https://mokori.onrender.com/api/weather?lat=35.33&lon=139.40',
    'https://mokori-media.onrender.com/api/weather?lat=35.33&lon=139.40'
  ];
  /* Cloudflare Worker の天気中継（スリープなし・数百msで返る）。古いAndroidで
     Open-Meteo 直アクセスや Render が詰まっても、ここが先に返せば表示できる。 */
  var WEATHER_WORKER_URL = 'https://dtab-gemini-proxy.hato-admin2026.workers.dev/api/weather?lat=35.33&lon=139.40';
  var WEATHER_WTTR_URL = 'https://wttr.in/Chigasaki?format=j1';
  var WEATHER_JMA_URL = 'https://www.jma.go.jp/bosai/forecast/data/forecast/140000.json';
  var WEEKDAYS = ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日'];

  var state = {
    theme: 'interior',
    tts: true,
    dim: false,
    geminiKey: '',
    geminiModel: 'gemini-2.5-flash',
    weather: null,
    listening: false,
    thinking: false,
    speaking: false,
    happy: false,
    recognition: null,
    recognitionActive: false,
    responseTimer: null,
    happyTimer: null,
    speechTimer: null,
    timerEndAt: 0,
    timerInterval: null,
    volume: 0.8
  };

  function loadState() {
    var savedTheme = storageGet(STORAGE_KEYS.theme);
    var savedTts = storageGet(STORAGE_KEYS.tts);
    var savedDim = storageGet(STORAGE_KEYS.dim);
    var savedModel = storageGet(STORAGE_KEYS.geminiModel);

    state.theme = savedTheme === 'companion' ? 'companion' : 'interior';
    state.tts = savedTts !== '0';
    state.dim = savedDim === '1';
    state.geminiKey = storageGet(STORAGE_KEYS.geminiKey) || '';
    state.geminiModel = savedModel ? trim(savedModel) : 'gemini-2.5-flash';
    if (!state.geminiModel) {
      state.geminiModel = 'gemini-2.5-flash';
    }
    var savedVol = storageGet(STORAGE_KEYS.volume);
    var volNum = savedVol === null || typeof savedVol === 'undefined' ? 80 : Number(savedVol);
    if (isNaN(volNum)) { volNum = 80; }
    if (volNum < 0) { volNum = 0; }
    if (volNum > 100) { volNum = 100; }
    state.volume = volNum / 100;
  }

  /* ------------------------------------------------------------------------
     Clock & greeting
     ------------------------------------------------------------------------ */

  function greetingForHour(hour) {
    if (hour < 5) {
      return '静かな夜を、ゆっくりと。';
    }
    if (hour < 11) {
      return 'おはよう。いい一日を。';
    }
    if (hour < 18) {
      return 'こんにちは。ひと息ついていってね。';
    }
    return 'こんばんは。いい夜を。';
  }

  function updateClock() {
    var now = new Date();
    var hm = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    var sec = pad2(now.getSeconds());
    var dateText = (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + WEEKDAYS[now.getDay()];

    setTextAll('.js-clock-hm', hm);
    setTextAll('.js-clock-sec', sec);
    setTextAll('.js-date', dateText);
    setTextAll('.js-greeting', greetingForHour(now.getHours()));
  }

  function formatHHMM(input) {
    var d = input instanceof Date ? input : new Date(input);
    if (isNaN(d.getTime())) {
      d = new Date();
    }
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* ------------------------------------------------------------------------
     Weather (Open-Meteo via XMLHttpRequest)
     ------------------------------------------------------------------------ */

  function weatherKind(code) {
    var c = Number(code);
    if (c === 0) {
      return 'sun';
    }
    if (c === 1 || c === 2) {
      return 'partly';
    }
    if (c === 3) {
      return 'cloud';
    }
    if (c === 45 || c === 48) {
      return 'fog';
    }
    if (c >= 51 && c <= 57) {
      return 'rain';
    }
    if (c >= 61 && c <= 67) {
      return 'rain';
    }
    if (c >= 71 && c <= 77) {
      return 'snow';
    }
    if (c >= 80 && c <= 82) {
      return 'rain';
    }
    if (c === 85 || c === 86) {
      return 'snow';
    }
    if (c >= 95) {
      return 'thunder';
    }
    return 'cloud';
  }

  function describeWeather(code) {
    var c = Number(code);
    if (c === 0) {
      return '快晴';
    }
    if (c === 1) {
      return 'おおむね晴れ';
    }
    if (c === 2) {
      return '晴れ時々くもり';
    }
    if (c === 3) {
      return 'くもり';
    }
    if (c === 45 || c === 48) {
      return '霧';
    }
    if (c >= 51 && c <= 57) {
      return '霧雨';
    }
    if (c >= 61 && c <= 67) {
      return '雨';
    }
    if (c >= 71 && c <= 77) {
      return '雪';
    }
    if (c >= 80 && c <= 82) {
      return 'にわか雨';
    }
    if (c === 85 || c === 86) {
      return 'にわか雪';
    }
    if (c >= 95) {
      return '雷雨';
    }
    return '天気';
  }

  function weatherSvg(code) {
    var kind = weatherKind(code);
    var sun = '<circle class="wi-sun" cx="32" cy="32" r="10"></circle><path class="wi-sun" d="M32 10v6M32 48v6M10 32h6M48 32h6M16.5 16.5l4.2 4.2M43.3 43.3l4.2 4.2M47.5 16.5l-4.2 4.2M20.7 43.3l-4.2 4.2"></path>';
    var cloud = '<path class="wi-cloud" d="M18 46h28a10 10 0 0 0 1.2-19.9A14 14 0 0 0 20.5 30 8.5 8.5 0 0 0 18 46z"></path>';
    var rainCloud = '<path class="wi-cloud" d="M18 40h28a10 10 0 0 0 1.2-19.9A14 14 0 0 0 20.5 24 8.5 8.5 0 0 0 18 40z"></path>';
    var body = '';

    if (kind === 'sun') {
      body = sun;
    } else if (kind === 'partly') {
      body = '<circle class="wi-sun" cx="24" cy="23" r="8"></circle><path class="wi-sun" d="M24 8v4M24 34v4M9 23h4M35 23h4M13.4 12.4l3 3M34.6 33.6l-3-3M38.6 12.4l-3 3"></path><path class="wi-cloud" d="M20 47h26a9 9 0 0 0 1-17.8A13 13 0 0 0 22 31a8 8 0 0 0-2 16z"></path>';
    } else if (kind === 'cloud') {
      body = cloud;
    } else if (kind === 'fog') {
      body = rainCloud + '<path class="wi-fog" d="M14 47h36M18 54h30M22 61h22"></path>';
    } else if (kind === 'rain') {
      body = rainCloud + '<path class="wi-rain" d="M23 48l-2 6M33 48l-2 6M43 48l-2 6"></path>';
    } else if (kind === 'snow') {
      body = rainCloud + '<circle class="wi-snow" cx="23" cy="52" r="2.2"></circle><circle class="wi-snow" cx="33" cy="56" r="2.2"></circle><circle class="wi-snow" cx="43" cy="52" r="2.2"></circle>';
    } else if (kind === 'thunder') {
      body = rainCloud + '<path class="wi-bolt" d="M34 44l-7 10h6l-2 9 10-12h-6l2-7z"></path>';
    } else {
      body = cloud;
    }

    return '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' + body + '</svg>';
  }

  function formatTemp(value) {
    var n = Number(value);
    var rounded;
    if (isNaN(n)) {
      return '--';
    }
    rounded = Math.round(n * 10) / 10;
    if (rounded === Math.floor(rounded)) {
      return String(Math.floor(rounded));
    }
    return String(rounded);
  }

  function formatInt(value) {
    var n = Number(value);
    if (isNaN(n)) {
      return '--';
    }
    return String(Math.round(n));
  }

  function renderWeather(weather, updatedLabel) {
    var i;
    var temps;
    var icons;
    var tempHtml;

    if (!weather) {
      return;
    }

    icons = queryAll('.js-weather-icon');
    for (i = 0; i < icons.length; i++) {
      icons[i].innerHTML = weatherSvg(weather.code);
    }

    tempHtml = formatTemp(weather.temp) + '<span class="deg">°</span>';
    temps = queryAll('.js-weather-temp');
    for (i = 0; i < temps.length; i++) {
      temps[i].innerHTML = tempHtml;
    }

    setTextAll('.js-weather-desc', weather.descText || describeWeather(weather.code));
    setTextAll('.js-weather-high-val', formatInt(weather.high) + '°');
    setTextAll('.js-weather-low-val', formatInt(weather.low) + '°');
    setTextAll('.js-weather-rain-val', formatInt(weather.rain) + '%');
    setTextAll('.js-weather-high', '最高 ' + formatInt(weather.high) + '°');
    setTextAll('.js-weather-rain', '降水 ' + formatInt(weather.rain) + '%');
    setTextAll('.js-weather-updated', updatedLabel || (formatHHMM(new Date()) + ' 更新'));
  }

  function loadWeatherCache() {
    var raw = storageGet(STORAGE_KEYS.weather);
    var cached;
    if (!raw) {
      return;
    }
    try {
      cached = JSON.parse(raw);
    } catch (e) {
      return;
    }
    if (cached && typeof cached.temp === 'number' && typeof cached.code === 'number') {
      state.weather = cached;
      renderWeather(cached, formatHHMM(cached.updatedAt || Date.now()) + ' 前回');
    }
  }

  function weatherErrorText(err) {
    if (!err) {
      return '不明';
    }
    if (err.kind === 'timeout') {
      return 'タイムアウト';
    }
    if (err.kind === 'http') {
      return 'HTTP ' + err.status;
    }
    if (err.kind === 'parse') {
      return 'JSON不正';
    }
    if (err.kind === 'schema') {
      return '応答不正';
    }
    return '通信エラー(0)';
  }

  function weatherClockLabel() {
    var d = new Date();
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function setWeatherDebug(text) {
    var nodes = queryAll('.js-weather-debug');
    var labels = queryAll('.js-weather-updated');
    var i;
    for (i = 0; i < nodes.length; i++) {
      if (text) {
        nodes[i].textContent = text;
        removeClass(nodes[i], 'hidden');
      } else {
        nodes[i].textContent = '';
        addClass(nodes[i], 'hidden');
      }
    }
    for (i = 0; i < labels.length; i++) {
      if (text) {
        labels[i].setAttribute('title', text);
      } else {
        labels[i].removeAttribute('title');
      }
    }
  }

  function requestWeatherJson(url, timeoutMs, callback) {
    var xhr;
    var finished = false;
    var guard = null;

    function done(err, data) {
      if (finished) {
        return;
      }
      finished = true;
      if (guard) {
        clearTimeout(guard);
        guard = null;
      }
      callback(err, data);
    }

    try {
      xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
    } catch (e) {
      done({ kind: 'network', status: 0 }, null);
      return;
    }
    try { xhr.timeout = timeoutMs || 8000; } catch (e1) {}
    xhr.onreadystatechange = function () {
      var data;
      if (xhr.readyState !== 4) {
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          data = JSON.parse(xhr.responseText);
        } catch (e2) {
          done({ kind: 'parse', status: xhr.status }, null);
          return;
        }
        done(null, data);
      } else if (xhr.status === 0) {
        done({ kind: 'network', status: 0 }, null);
      } else {
        done({ kind: 'http', status: xhr.status }, null);
      }
    };
    xhr.onerror = function () { done({ kind: 'network', status: 0 }, null); };
    xhr.ontimeout = function () { done({ kind: 'timeout', status: 0 }, null); };
    guard = setTimeout(function () { done({ kind: 'timeout', status: 0 }, null); }, (timeoutMs || 8000) + 1200);
    try {
      xhr.send();
    } catch (e3) {
      done({ kind: 'network', status: 0 }, null);
    }
  }

  function parseOpenMeteoWeather(data) {
    var current = data && data.current ? data.current : null;
    var daily = data && data.daily ? data.daily : null;
    var weather;

    if (!current || typeof current.temperature_2m === 'undefined') {
      return null;
    }
    weather = {
      temp: Number(current.temperature_2m),
      code: Number(current.weather_code),
      high: daily && daily.temperature_2m_max ? Number(daily.temperature_2m_max[0]) : NaN,
      low: daily && daily.temperature_2m_min ? Number(daily.temperature_2m_min[0]) : NaN,
      rain: daily && daily.precipitation_probability_max ? Number(daily.precipitation_probability_max[0]) : NaN,
      updatedAt: Date.now(),
      source: 'open-meteo'
    };
    if (isNaN(weather.temp) || isNaN(weather.code)) {
      return null;
    }
    return weather;
  }

  function wwoToWmo(code) {
    var c = Number(code);
    if (c === 113) {
      return 0;
    }
    if (c === 116) {
      return 1;
    }
    if (c === 119 || c === 122) {
      return 3;
    }
    if (c === 143 || c === 248 || c === 260) {
      return 45;
    }
    if (c === 200 || c === 386 || c === 389 || c === 392 || c === 395) {
      return 95;
    }
    if (c === 179 || c === 182 || c === 185 || c === 227 || c === 230 || c === 317 || c === 320 || c === 323 || c === 326 || c === 329 || c === 332 || c === 335 || c === 338 || c === 350 || c === 362 || c === 365 || c === 368 || c === 371 || c === 374 || c === 377) {
      return 71;
    }
    if (c === 176 || c === 263 || c === 266 || c === 281 || c === 284 || c === 293 || c === 296 || c === 299 || c === 302 || c === 305 || c === 308 || c === 311 || c === 314 || c === 353 || c === 356 || c === 359) {
      return 61;
    }
    return 3;
  }

  function parseWttrWeather(data) {
    var cur = data && data.current_condition && data.current_condition[0] ? data.current_condition[0] : null;
    var days = data && data.weather ? data.weather : null;
    var today = days && days[0] ? days[0] : null;
    var rain = NaN;
    var hourly;
    var i;
    var v;
    var weather;

    if (!cur || typeof cur.temp_C === 'undefined') {
      return null;
    }
    if (today && today.hourly && today.hourly.length) {
      hourly = today.hourly;
      for (i = 0; i < hourly.length; i++) {
        if (hourly[i] && typeof hourly[i].chanceofrain !== 'undefined') {
          v = Number(hourly[i].chanceofrain);
          if (!isNaN(v) && (isNaN(rain) || v > rain)) {
            rain = v;
          }
        }
      }
    }
    weather = {
      temp: Number(cur.temp_C),
      code: wwoToWmo(cur.weatherCode),
      high: today ? Number(today.maxtempC) : NaN,
      low: today ? Number(today.mintempC) : NaN,
      rain: rain,
      updatedAt: Date.now(),
      source: 'wttr.in'
    };
    if (isNaN(weather.temp)) {
      return null;
    }
    return weather;
  }

  function jmaWeatherCode(text) {
    var t = String(text || '');
    if (t.indexOf('雪') !== -1) {
      return 71;
    }
    if (t.indexOf('雷') !== -1) {
      return 95;
    }
    if (t.indexOf('雨') !== -1) {
      return 61;
    }
    if (t.indexOf('晴') !== -1 && t.indexOf('くもり') !== -1) {
      return 2;
    }
    if (t.indexOf('晴') !== -1) {
      return 0;
    }
    return 3;
  }

  function parseJmaWeather(data) {
    var series;
    var areaSets;
    var east;
    var i;
    var j;
    var a;
    var desc = '';
    var popToday = NaN;
    var pops;
    var popArea;
    var today;
    var td;
    var weather;

    if (!data || !data.length) {
      return null;
    }
    series = data[0] && data[0].timeSeries ? data[0].timeSeries : null;
    if (!series || !series.length) {
      return null;
    }
    areaSets = series[0] && series[0].areas ? series[0].areas : [];
    for (i = 0; i < areaSets.length; i++) {
      a = areaSets[i];
      if (a && a.area && (a.area.name === '東部' || a.area.name === '湘南')) {
        east = a;
        break;
      }
    }
    if (!east && areaSets.length) {
      east = areaSets[0];
    }
    if (!east || !east.weathers || !east.weathers.length) {
      return null;
    }
    desc = String(east.weathers[0] || '').replace(/[\s　]+/g, ' ').replace(/^\s+|\s+$/g, '');

    /* 今日の降水確率（東部） */
    today = new Date();
    today = today.getFullYear() + '-' + pad2(today.getMonth() + 1) + '-' + pad2(today.getDate());
    if (series[1] && series[1].areas) {
      for (i = 0; i < series[1].areas.length; i++) {
        popArea = series[1].areas[i];
        if (popArea && popArea.area && popArea.area.name === east.area.name) {
          pops = popArea.pops || [];
          for (j = 0; j < pops.length; j++) {
            td = series[1].timeDefines && series[1].timeDefines[j] ? String(series[1].timeDefines[j]).slice(0, 10) : '';
            if (td === today) {
              if (isNaN(popToday) || Number(pops[j]) > popToday) {
                popToday = Number(pops[j]);
              }
            }
          }
          break;
        }
      }
    }

    weather = {
      temp: NaN,
      code: jmaWeatherCode(desc),
      high: NaN,
      low: NaN,
      rain: popToday,
      descText: desc,
      updatedAt: Date.now(),
      source: '気象庁'
    };
    if (!desc) {
      return null;
    }
    return weather;
  }

  function parseRelayWeather(data) {
    var weather;
    if (!data || typeof data !== 'object') {
      return null;
    }
    if (data.current && typeof data.current.temperature_2m !== 'undefined') {
      return parseOpenMeteoWeather(data);
    }
    if (typeof data.temp === 'undefined' && typeof data.code === 'undefined') {
      return null;
    }
    weather = {
      temp: (data.temp === null || typeof data.temp === 'undefined') ? NaN : Number(data.temp),
      code: Number(data.code),
      high: (data.high === null || typeof data.high === 'undefined') ? NaN : Number(data.high),
      low: (data.low === null || typeof data.low === 'undefined') ? NaN : Number(data.low),
      rain: (data.rain === null || typeof data.rain === 'undefined') ? NaN : Number(data.rain),
      descText: data.desc || '',
      updatedAt: Date.now(),
      source: data.source || '中継'
    };
    if (isNaN(weather.code)) {
      return null;
    }
    if (isNaN(weather.temp) && !weather.descText) {
      return null;
    }
    return weather;
  }

  function applyWeatherObject(weather) {
    state.weather = weather;
    storageSet(STORAGE_KEYS.weather, JSON.stringify(weather));
    setWeatherDebug('');
    var labelSource = weather.source || '';
    if (labelSource === 'worker-open-meteo') { labelSource = 'Open-Meteo'; }
    else if (labelSource === 'worker-jma') { labelSource = '気象庁'; }
    renderWeather(weather, formatHHMM(new Date()) + ' 更新' + (labelSource && labelSource !== 'open-meteo' ? '・' + labelSource : ''));
  }

  function raceWeather(sources, timeoutMs, callback) {
    var finished = false;
    var remaining = sources.length;
    var attempts = [];
    var guard = null;
    var i;

    function finishOk(weather) {
      if (finished) { return; }
      finished = true;
      if (guard) { clearTimeout(guard); guard = null; }
      callback(null, weather, attempts);
    }
    function finishAll() {
      if (finished) { return; }
      finished = true;
      if (guard) { clearTimeout(guard); guard = null; }
      callback(attempts, null, attempts);
    }
    if (!sources.length) {
      finishAll();
      return;
    }
    for (i = 0; i < sources.length; i++) {
      (function (idx, src) {
        requestWeatherJson(src.url, timeoutMs, function (err, data) {
          var parsed = null;
          if (finished) { return; }
          if (!err && data) {
            parsed = src.parser(data);
            if (parsed) {
              finishOk(parsed);
              return;
            }
            err = { kind: 'schema', status: 0 };
          }
          attempts[idx] = { name: src.name, err: err || { kind: 'network', status: 0 } };
          remaining -= 1;
          if (remaining <= 0) { finishAll(); }
        });
      })(i, sources[i]);
    }
    guard = setTimeout(function () {
      var k;
      if (finished) { return; }
      for (k = 0; k < sources.length; k++) {
        if (!attempts[k]) { attempts[k] = { name: sources[k].name, err: { kind: 'timeout', status: 0 } }; }
      }
      finishAll();
    }, timeoutMs + 1800);
  }

  /* 天気は「速い取得元を並列に叩き、最初に返ったものを使う」。
     1) Worker(Cloudflare) / mokori中継2つ / Open-Meteo直
     2) だめなら 気象庁 / wttr.in を並列に */
  function fetchWeather() {
    var fastSources = [
      { name: 'Worker', url: WEATHER_WORKER_URL, parser: parseRelayWeather },
      { name: '中継1', url: WEATHER_RELAYS[0], parser: parseRelayWeather },
      { name: '中継2', url: WEATHER_RELAYS[1], parser: parseRelayWeather },
      { name: '直接', url: WEATHER_URL, parser: parseOpenMeteoWeather }
    ];
    var slowSources = [
      { name: 'JMA', url: WEATHER_JMA_URL, parser: parseJmaWeather },
      { name: 'wttr', url: WEATHER_WTTR_URL, parser: parseWttrWeather }
    ];
    var allAttempts = [];

    function formatAttempts() {
      var parts = [];
      var i;
      for (i = 0; i < allAttempts.length; i++) {
        parts.push(allAttempts[i].name + ':' + weatherErrorText(allAttempts[i].err));
      }
      return parts.join(' / ');
    }

    function finishFail() {
      setWeatherDebug('天気取得失敗 → ' + formatAttempts() + '（端末時刻 ' + weatherClockLabel() + '）');
      if (state.weather) {
        setTextAll('.js-weather-updated', formatHHMM(state.weather.updatedAt || Date.now()) + ' 前回');
      } else {
        setTextAll('.js-weather-updated', '取得エラー');
        setTextAll('.js-weather-desc', '天気を取得できません');
      }
    }

    raceWeather(fastSources, 5000, function (err, weather, attempts) {
      var i;
      for (i = 0; i < attempts.length; i++) {
        if (attempts[i]) { allAttempts.push(attempts[i]); }
      }
      if (weather) {
        applyWeatherObject(weather);
        return;
      }
      raceWeather(slowSources, 5000, function (err2, weather2, attempts2) {
        var j;
        for (j = 0; j < attempts2.length; j++) {
          if (attempts2[j]) { allAttempts.push(attempts2[j]); }
        }
        if (weather2) {
          applyWeatherObject(weather2);
          return;
        }
        finishFail();
      });
    });
  }

  function weatherReply() {
    var w = state.weather;
    var text;
    if (!w) {
      fetchWeather();
      return 'いま天気を取得中だよ。ちょっと待ってから、もう一度聞いてね。';
    }

    if (isNaN(Number(w.temp))) {
      text = '茅ヶ崎は今 ' + (w.descText || describeWeather(w.code)) + '。降水確率は ' + formatInt(w.rain) + '% だよ。';
    } else {
      text = '茅ヶ崎は今 ' + formatTemp(w.temp) + '℃、' + (w.descText || describeWeather(w.code)) + '。今日は最高 ' + formatInt(w.high) + '℃、最低 ' + formatInt(w.low) + '℃、降水確率は ' + formatInt(w.rain) + '% だよ。';
    }
    if (!isNaN(Number(w.rain)) && Number(w.rain) >= 50) {
      text += '雨が降りそうだから、傘があるといいかも。';
    } else if (!isNaN(Number(w.temp)) && Number(w.temp) <= 5) {
      text += 'かなり冷えるから、あたたかくしてね。';
    } else if (!isNaN(Number(w.temp)) && Number(w.temp) >= 28) {
      text += '暑いから、水分をこまめにとってね。';
    }
    return text;
  }

  /* ------------------------------------------------------------------------
     Procedural lo-fi music player (Web Audio API)
     ------------------------------------------------------------------------ */

  var AUDIO_TRACKS = [
    {
      title: 'Midnight Window',
      sub: 'Lo-Fi Ambient · 72 BPM',
      bpm: 72,
      duration: 168,
      chords: [[50, 3, 7, 10], [46, 4, 7, 10], [53, 4, 7, 11], [48, 4, 7, 10]],
      scale: [62, 65, 67, 69, 72, 74, 77, 79],
      melody: [0, -1, 2, -1, 4, -1, 3, -1, 2, -1, 5, -1, 4, -1, 2, -1, 0, -1, 3, -1, 5, -1, 4, -1, 2, -1, 1, -1, 0, -1, -1, -1],
      hat: true,
      kick: true
    },
    {
      title: 'Rainy Tea',
      sub: 'Warm Lo-Fi · 66 BPM',
      bpm: 66,
      duration: 180,
      chords: [[48, 3, 7, 10], [45, 4, 7, 11], [50, 3, 7, 10], [43, 4, 7, 10]],
      scale: [60, 63, 65, 67, 70, 72, 75, 77],
      melody: [0, -1, -1, 2, -1, 4, -1, 3, -1, 5, -1, 4, 2, -1, -1, 1, 0, -1, 3, -1, 5, -1, 6, -1, 4, -1, 2, -1, 1, -1, -1, -1],
      hat: true,
      kick: false
    },
    {
      title: 'Sea Breeze',
      sub: 'Soft Chill · 80 BPM',
      bpm: 80,
      duration: 156,
      chords: [[53, 4, 7, 11], [48, 4, 7, 10], [50, 3, 7, 10], [55, 4, 7, 10]],
      scale: [65, 67, 69, 72, 74, 77, 79, 81],
      melody: [2, -1, 4, -1, 5, -1, 4, 2, 3, -1, 5, -1, 6, -1, 5, -1, 4, -1, 2, -1, 3, -1, 1, -1, 0, -1, 2, -1, 4, -1, -1, -1],
      hat: true,
      kick: true
    },
    {
      title: 'Soft Focus',
      sub: 'Dreamy Study · 76 BPM',
      bpm: 76,
      duration: 174,
      chords: [[45, 3, 7, 10], [41, 4, 7, 10], [48, 4, 7, 11], [43, 4, 7, 10]],
      scale: [57, 60, 62, 64, 67, 69, 72, 74],
      melody: [0, -1, 2, 4, -1, 5, -1, 4, -1, 2, -1, 3, -1, 4, -1, -1, 5, -1, 4, -1, 2, -1, 3, -1, 1, -1, 0, -1, 2, -1, -1, -1],
      hat: false,
      kick: true
    }
  ];

  var audio = {
    ctx: null,
    master: null,
    limiter: null,
    outGain: null,
    bus: null,
    delay: null,
    noiseBuffer: null,
    playing: false,
    trackIndex: 0,
    elapsedBase: 0,
    startedAt: 0,
    step: 0,
    nextNoteTime: 0,
    timer: null
  };

  /* ------------------------------------------------------------------------
     Real music search & full-song playback
     - Search : mokori.onrender.com /api/music/search (CORS *) -> mokori-media -> iTunes Search API
     - Full   : mokori-media.onrender.com /api/music/full (JSON resolver) -> /api/music/fullfile (Range, mp3/m4a)
     - Preview: iTunes previewUrl (30s) as fallback, then mokori-media /api/music/stream
     All requests use XMLHttpRequest (ES5) for Android 5.1.1 compatibility.
     ------------------------------------------------------------------------ */

  var MUSIC_API_BASE = 'https://mokori.onrender.com';
  var MEDIA_API_BASE = 'https://mokori-media.onrender.com';
  var ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';

  /* Free AI relay endpoint (Cloudflare Worker: Workers AI free, no API key needed).
     The relay is deployed at work/dtab-gemini-proxy (uses Cloudflare Workers AI). */
  var FREE_AI_URL = 'https://dtab-gemini-proxy.hato-admin2026.workers.dev/api/chat';
  var FREE_AI_MUSIC_URL = 'https://dtab-gemini-proxy.hato-admin2026.workers.dev/api/music-query';

  /* ---- 曲検索の正規化・一致判定（カタカナ→英語タイトル対応・誤爆防止） ----
     - カタカナだけの表記（音声入力で「マイボイスマイライフ」になりがち）を、
       よく使う語の辞書で英語に直して再検索する。辞書に無い語は AI 中継で補う。
     - 検索結果は必ずクエリとの一致度で採点し、しきい値未満は捨てる。
       一致する曲が無ければ別の曲を流さず「見つからなかった」と返す。 */
  var MUSIC_MATCH_MIN = 0.74;

  var KATA_EN_WORDS = {
    'アイ': 'i',     'アイス': 'ice',     'アイドル': 'idol',     'アイリッシュ': 'eilish',
    'アウェイ': 'away',     'アウト': 'out',     'アウトサイド': 'outside',     'アグリー': 'ugly',
    'アゲイン': 'again',     'アス': 'us',     'アズ': 'as',     'アット': 'at',
    'アップ': 'up',     'アップタウン': 'uptown',     'アデル': 'adele',     'アバウト': 'about',
    'アム': 'am',     'アミーゴ': 'amigo',     'アラウンド': 'around',     'アリアナ': 'ariana',     'アンダー': 'under',
    'アンド': 'and',     'アー': 'are',     'イェー': 'yeah',     'イエス': 'yes',
    'イエスタデイ': 'yesterday',     'イエロー': 'yellow',     'イズ': 'is',     'イッツ': 'its',
    'イット': 'it',     'イフ': 'if',     'イブ': 'eve',     'イブニング': 'evening',     'イン': 'in',
    'インサイド': 'inside',     'インサニティ': 'insanity',     'イントゥ': 'into',     'イージー': 'easy',
    'ウィズ': 'with',     'ウィッシュ': 'wish',     'ウィル': 'will',     'ウィンター': 'winter',
    'ウィンド': 'wind',     'ウィー': 'we',     'ウィーク': 'weak',     'ウィークンド': 'weeknd',
    'ウェイ': 'way',     'ウェイク': 'wake',     'ウェスト': 'west',     'ウェディング': 'wedding',
    'ウォナ': 'wanna',     'ウォント': 'want',     'ウォントユー': 'want you',     'ウォーム': 'warm',
    'エイト': 'eight',     'エイミー': 'amy',     'エクスキューズ': 'excuse',     'エターナル': 'eternal',
    'エド': 'ed',     'エニシング': 'anything',     'エニワン': 'anyone',     'エブリシング': 'everything',
    'エブリデイ': 'everyday',     'エブリワン': 'everyone',     'エミネム': 'eminem',     'エンジェル': 'angel',
    'エンジェルス': 'angels',     'エンド': 'end',     'オア': 'or',     'オアシス': 'oasis',
    'オフ': 'off',     'オブ': 'of',     'オレンジ': 'orange',     'オン': 'on',
    'オンリー': 'only',     'オーケー': 'ok',     'オーシャン': 'ocean',     'オータム': 'autumn',
    'オーバー': 'over',     'オーライ': 'alright',     'オール': 'all',     'オールウェイズ': 'always',
    'オールド': 'old',     'カニエ': 'kanye',     'カベロ': 'cabello',     'カミラ': 'camila',
    'カム': 'come',     'カリフォルニア': 'california',     'ガガ': 'gaga',     'ガナ': 'gonna',
    'ガーデン': 'garden',     'ガール': 'girl',     'ガールフレンド': 'girlfriend',     'キャット': 'cat',     'キャロル': 'carol',
    'キャンディ': 'candy',     'キャンディー': 'candy',     'キャント': 'cant',     'キング': 'king',
    'ギブ': 'give',     'ギブミー': 'give me',     'クイーン': 'queen',     'クライ': 'cry',
    'クラウド': 'cloud',     'クラシック': 'classic',     'クリスマス': 'christmas',     'クリスマスイブ': 'christmas eve',     'クレイジー': 'crazy',
    'クール': 'cool',     'グッド': 'good',     'グッバイ': 'goodbye',     'グランデ': 'grande',
    'グリーン': 'green',     'ケイティ': 'katy',     'ゲーム': 'game',     'コズ': 'cause',
    'コーヒー': 'coffee',     'コールド': 'cold',     'コールドプレイ': 'coldplay',     'ゴッド': 'god',
    'ゴメス': 'gomez',     'ゴー': 'go',     'ゴースト': 'ghost',     'ゴールド': 'gold',
    'サイド': 'side',     'サイレント': 'silent',     'サウンド': 'sound',     'サマー': 'summer',
    'サム': 'sam',     'サムシング': 'something',     'サムタイムズ': 'sometimes',     'サムワン': 'someone',
    'サン': 'sun',     'サンキュー': 'thank you',     'サンクス': 'thanks',     'サンシャイン': 'sunshine',     'サンタ': 'santa',     'サンタクロース': 'santa claus',
    'サンダー': 'thunder',     'サード': 'third',     'ザット': 'that',     'シェイプ': 'shape',
    'シスター': 'sister',     'シックス': 'six',     'シティ': 'city',     'シャイ': 'shy',
    'シャイニング': 'shining',     'シャイニー': 'shiny',     'シャドウ': 'shadow',     'シュガー': 'sugar',
    'ショウミー': 'show me',     'ショー': 'show',     'ショート': 'short',     'ショーン': 'shawn',
    'シルバー': 'silver',     'シンガー': 'singer',     'シンプル': 'simple',     'シー': 'sea',
    'シークレット': 'secret',     'シーラン': 'sheeran',     'ジェントルマン': 'gentleman',     'ジャクソン': 'jackson',
    'ジャスティン': 'justin',     'ジャスト': 'just',     'ジャズ': 'jazz',     'ジュード': 'jude',
    'ジーン': 'jean',     'ジングル': 'jingle',     'スイート': 'sweet',     'スウィフト': 'swift',     'スカイ': 'sky',
    'スタイルズ': 'styles',     'スター': 'star',     'スタート': 'start',     'スターライト': 'starlight',
    'ステイ': 'stay',     'ステイウィズミー': 'stay with me',     'ステージ': 'stage',     'ストリート': 'street',
    'ストロング': 'strong',     'ストーム': 'storm',     'ストーリー': 'story',     'スノー': 'snow',     'スノーマン': 'snowman',
    'スプリング': 'spring',     'スペシャル': 'special',     'スマイル': 'smile',     'スミス': 'smith',
    'スモール': 'small',     'スリー': 'three',     'スロー': 'slow',     'セカンド': 'second',
    'セクシー': 'sexy',     'セブン': 'seven',     'セレーナ': 'selena',     'センター': 'center',
    'ゼア': 'there',     'ゼイ': 'they',     'ゼイン': 'zayn',     'ゼム': 'them',
    'ソウル': 'soul',     'ソフト': 'soft',     'ソング': 'song',     'ソー': 'so',
    'ソーリー': 'sorry',     'タイム': 'time',     'タイムズ': 'times',     'タウン': 'town',
    'ダウン': 'down',     'ダウンタウン': 'downtown',     'ダディ': 'daddy',     'ダンス': 'dance',
    'ダーク': 'dark',     'ダーリン': 'darling',     'チャーリー': 'charlie',     'チョコレート': 'chocolate',
    'ツリー': 'tree',     'ツー': 'two',     'ティアーズ': 'tears',     'ティー': 'tea',
    'テイク': 'take',     'テイクミー': 'take me',     'テイト': 'tate',     'テイラー': 'taylor',
    'テル': 'tell',     'テルミー': 'tell me',     'テン': 'ten',     'ディス': 'this',
    'ディーパー': 'deeper',     'デイ': 'day',     'デスパシート': 'despacito',     'デビル': 'devil',
    'デュア': 'dua',     'トゥ': 'to',     'トゥゲザー': 'together',     'トゥデイ': 'today',     'トナカイ': 'reindeer',
    'トゥナイト': 'tonight',     'トゥモロー': 'tomorrow',     'トウキョウ': 'tokyo',     'トップ': 'top',
    'トーキョー': 'tokyo',     'ドリーミング': 'dreaming',     'ドリーム': 'dream',     'ドリームス': 'dreams',
    'ドレイク': 'drake',     'ドント': 'dont',     'ドージャ': 'doja',     'ナイト': 'night',
    'ナイン': 'nine',     'ナッシング': 'nothing',     'ニュー': 'new',     'ニューヨーク': 'new york',
    'ニルヴァーナ': 'nirvana',     'ニード': 'need',     'ニードユー': 'need you',     'ネクスト': 'next',
    'ネバー': 'never',     'ノイズ': 'noise',     'ノット': 'not',     'ノー': 'no',
    'ハイ': 'high',     'ハイヤー': 'higher',     'ハウ': 'how',     'ハッピー': 'happy',
    'ハニー': 'honey',     'ハリー': 'harry',     'ハロウィン': 'halloween',     'ハロー': 'hello',
    'ハワイ': 'hawaii',     'ハート': 'heart',     'ハード': 'hard',     'ハーモニー': 'harmony',
    'バイ': 'by',     'バイバイ': 'bye bye',     'バック': 'back',     'バット': 'but',
    'バッド': 'bad',     'バラード': 'ballad',     'バレンタイン': 'valentine',     'バンド': 'band',
    'バースデー': 'birthday',     'パパ': 'papa',     'パラダイス': 'paradise',     'パリ': 'paris',
    'パーク': 'park',     'パーティ': 'party',     'パーティー': 'party',     'パーフェクト': 'perfect',
    'パープル': 'purple',     'ヒア': 'here',     'ヒップホップ': 'hip hop',     'ヒロイン': 'heroine',
    'ヒー': 'he',     'ヒーロー': 'hero',     'ビコーズ': 'because',     'ビター': 'bitter',
    'ビッグ': 'big',     'ビューティ': 'beauty',     'ビューティフル': 'beautiful',     'ビューティー': 'beauty',
    'ビヨンセ': 'beyonce',     'ビリー': 'billie',     'ビリーアイリッシュ': 'billie eilish',     'ビー': 'be',
    'ビーチ': 'beach',     'ビート': 'beat',     'ビートルズ': 'beatles',     'ビーバー': 'bieber',
    'ビール': 'beer',     'ピンク': 'pink',     'ピース': 'peace',     'ファイア': 'fire',
    'ファイブ': 'five',     'ファスト': 'fast',     'ファミリー': 'family',     'ファンク': 'funk',
    'ファンタジー': 'fantasy',     'ファースト': 'first',     'フィーリング': 'feeling',     'フィール': 'feel',
    'フィールズ': 'feels',     'フォー': 'for',     'フォーエバー': 'forever',     'フライ': 'fly',
    'フライト': 'flight',     'フラワー': 'flower',     'フリー': 'free',     'フレイム': 'flame',
    'フレンズ': 'friends',     'フレンド': 'friend',     'フロム': 'from',     'フロント': 'front',
    'フー': 'who',     'フール': 'fool',     'フールズ': 'fools',     'ブライト': 'bright',
    'ブライトサイド': 'brightside',     'ブラザー': 'brother',     'ブラック': 'black',     'ブルー': 'blue',
    'ブルース': 'blues',     'ブルーノ': 'bruno',     'プリティー': 'pretty',     'プリテンダー': 'pretender',
    'プリンス': 'prince',     'プリンセス': 'princess',     'プリーズ': 'please',     'プレイ': 'play',     'プレゼント': 'present',
    'プレイヤー': 'player',     'プース': 'puth',     'ヘイ': 'hey',     'ヘブン': 'heaven',
    'ベイビー': 'baby',     'ベスト': 'best',     'ペイフォン': 'payphone',     'ペリー': 'perry',     'ベル': 'bell',     'ベルス': 'bells',
    'ホエア': 'where',     'ホエン': 'when',     'ホット': 'hot',     'ホワイ': 'why',
    'ホワイト': 'white',     'ホワット': 'what',     'ホープ': 'hope',     'ホーム': 'home',
    'ボイス': 'voice',     'ボトム': 'bottom',     'ボーイ': 'boy',     'ボーイフレンド': 'boyfriend',
    'ポア': 'poor',     'ポスト': 'post',     'ポップ': 'pop',     'マイ': 'my',
    'マイアミ': 'miami',     'マイケル': 'michael',     'マウンテン': 'mountain',     'マクレー': 'mcrae',
    'マジック': 'magic',     'マドンナ': 'madonna',     'ママ': 'mama',     'マミー': 'mommy',
    'マルーン': 'maroon',     'マローン': 'malone',     'マーズ': 'mars',     'ミスター': 'mister',
    'ミステリー': 'mystery',     'ミセス': 'mrs',     'ミュージック': 'music',     'ミラクル': 'miracle',
    'ミー': 'me',     'ムービー': 'movie',     'ムーン': 'moon',     'メタリカ': 'metallica',
    'メモリー': 'memory',     'メモリーズ': 'memories',     'メロウ': 'mellow',     'メロディ': 'melody',
    'メロディー': 'melody',     'メンデス': 'mendes',     'モア': 'more',     'モンスター': 'monster',
    'モーニング': 'morning',     'ヤング': 'young',     'ユア': 'your',     'ユー': 'you',
    'ユーアー': 'you are',     'ライク': 'like',     'ライト': 'light',     'ライフ': 'life',
    'ラウド': 'loud',     'ラスト': 'last',     'ラッキー': 'lucky',     'ラブ': 'love',
    'ラブソング': 'love song',     'ラブリー': 'lovely',     'ララ': 'la la',     'ラヴ': 'love',
    'ラヴァー': 'lover',     'リアーナ': 'rihanna',     'リズム': 'rhythm',     'リッチ': 'rich',
    'リトル': 'little',     'リバー': 'river',     'リパ': 'lipa',     'リーフ': 'leaf',
    'レイン': 'rain',     'レインボー': 'rainbow',     'レット': 'let',     'レッド': 'red',
    'レディ': 'lady',     'レディオヘッド': 'radiohead',     'レディー': 'lady',     'レモン': 'lemon',
    'ロウ': 'low',     'ロサンゼルス': 'los angeles',     'ロック': 'rock',     'ロックンロール': 'rock n roll',
    'ロング': 'long',     'ロンドン': 'london',     'ロンリー': 'lonely',     'ローズ': 'rose',
    'ロード': 'road',     'ワイルド': 'wild',     'ワイン': 'wine',     'ワインハウス': 'winehouse',
    'ワン': 'one',     'ワンダー': 'wonder',     'ワールド': 'world'
  };

  var MUSIC_STOP_WORDS = {
    'の': 1, 'を': 1, 'は': 1, 'が': 1, 'に': 1, 'で': 1, 'と': 1, 'て': 1, 'も': 1, 'や': 1,
    'ね': 1, 'よ': 1, 'か': 1, 'って': 1, 'っていう': 1, 'という': 1,
    '曲': 1, '音楽': 1, 'ミュージック': 1, '歌': 1, 'うた': 1, 'かけて': 1, '流して': 1,
    '聴いて': 1, '聞いて': 1, '再生': 1, 'おすすめ': 1, 'オススメ': 1, 'a': 1, 'an': 1, 'the': 1
  };

  var MUSIC_VARIANT_RE = /\b(acoustic|live|cover|remix|instrumental|karaoke|off\s*vocal|sped\s*up|slowed|nightcore|remaster|remastered|demo|version|ver\.?|loop|8d|piano|orchestra|music\s*box)\b|オルゴール|カラオケ|歌ってみた|弾き語り|ライブ|ライヴ|アコースティック|リミックス|カバー|インスト|オルガン|ピアノ|演奏|伴奏|first\s*take/i;

  var SIMPLIFIED_FOLD = {
    '師': '师', '恵': '惠', '澤': '泽', '樹': '树', '蓮': '莲', '東': '东', '濱': '滨', '邊': '边',
    '廣': '广', '龍': '龙', '戀': '恋', '樂': '乐', '學': '学', '國': '国', '會': '会', '櫻': '樱',
    '島': '岛', '橋': '桥', '鐵': '铁', '電': '电', '風': '风', '雲': '云', '夢': '梦', '聲': '声',
    '聽': '听', '涙': '泪', '顏': '颜', '顔': '颜', '氣': '气', '來': '来', '團': '团'
  };

  function normalizeNfc(value) {
    var s = String(value === null || typeof value === 'undefined' ? '' : value);
    if (typeof s.normalize === 'function') {
      try { return s.normalize('NFC'); } catch (e) { return s; }
    }
    return s;
  }

  function foldSimplified(text) {
    return String(text || '').replace(/[師恵澤樹蓮東濱邊廣龍戀樂學國會櫻島橋鐵電風雲夢聲聽涙顏顔氣來團]/g, function (ch) {
      return SIMPLIFIED_FOLD[ch] || ch;
    });
  }

  function halfWidthText(value) {
    var text = normalizeNfc(value);
    text = text.replace(/[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    });
    return text;
  }

  function isJapaneseToken(tk) {
    return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(tk) && !/[0-9a-z]/.test(tk);
  }

  function compactMatch(value) {
    var s = halfWidthText(value).toLowerCase();
    s = s.replace(/[\u2019'`\u00b4]/g, '');
    s = foldSimplified(s);
    /* 「ラスト・クリスマス」と「ラストクリスマス」を同じに扱う（中黒は無視） */
    s = s.replace(/[\u30fb\uff65]/g, '');
    s = s.replace(/[^0-9a-z\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, '');
    return s;
  }

  function splitQueryTokens(text) {
    var s = halfWidthText(text).toLowerCase();
    var raw;
    var out = [];
    var i;
    var k;
    var tok;
    var parts;
    s = s.replace(/[\u2019'`\u00b4]/g, '');
    s = s.replace(/[\u30fb\uff65]/g, ' ');
    s = s.replace(/[^0-9a-z\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, ' ');
    raw = s.split(' ');
    function push(t) {
      if (!t) { return; }
      if (Object.prototype.hasOwnProperty.call(MUSIC_STOP_WORDS, t)) { return; }
      if (out.indexOf(t) === -1) { out.push(t); }
    }
    for (i = 0; i < raw.length; i++) {
      tok = raw[i];
      if (!tok) { continue; }
      if (tok.indexOf('の') > 0 && tok.indexOf('の') < tok.length - 1) {
        parts = tok.split('の');
        for (k = 0; k < parts.length; k++) { push(parts[k]); }
      } else {
        push(tok);
      }
    }
    return out;
  }

  function lookupKataWord(piece) {
    var alt;
    if (Object.prototype.hasOwnProperty.call(KATA_EN_WORDS, piece)) { return KATA_EN_WORDS[piece]; }
    alt = piece.replace(/ヴ/g, 'ブ');
    if (alt !== piece && Object.prototype.hasOwnProperty.call(KATA_EN_WORDS, alt)) { return KATA_EN_WORDS[alt]; }
    if (piece.length > 2 && piece.slice(-1) === 'ー') {
      alt = piece.slice(0, -1);
      if (Object.prototype.hasOwnProperty.call(KATA_EN_WORDS, alt)) { return KATA_EN_WORDS[alt]; }
      alt = alt.replace(/ヴ/g, 'ブ');
      if (Object.prototype.hasOwnProperty.call(KATA_EN_WORDS, alt)) { return KATA_EN_WORDS[alt]; }
    }
    return '';
  }

  function katakanaRunToEnglish(run) {
    var out = [];
    var buf = '';
    var i = 0;
    var maxLen = 10;
    var len;
    var piece;
    var en;
    var matched = 0;
    var leftover = 0;
    while (i < run.length) {
      en = '';
      for (len = Math.min(maxLen, run.length - i); len >= 1; len--) {
        piece = run.substr(i, len);
        en = lookupKataWord(piece);
        if (en) { break; }
      }
      if (en) {
        if (buf) { out.push(buf); buf = ''; }
        out.push(en);
        i += piece.length;
        matched += 1;
      } else {
        buf += run.charAt(i);
        leftover += 1;
        i += 1;
      }
    }
    if (buf) { out.push(buf); }
    return { text: trim(out.join(' ').replace(/\s+/g, ' ')), matched: matched > 0, leftover: leftover };
  }

  /* クエリ中のカタカナのかたまりを英語に直す。
     full: クエリ全体（カタカナ部分だけ置換） / kanaOnly: カタカナ部分だけの英語 */
  function expandKanaInQuery(q) {
    var text = halfWidthText(q);
    var re = /[\u30a0-\u30ff\u30fc]+/g;
    var fullParts = [];
    var kanaParts = [];
    var last = 0;
    var any = false;
    var m;
    var seg;
    while ((m = re.exec(text)) !== null) {
      fullParts.push(text.slice(last, m.index));
      seg = katakanaRunToEnglish(m[0]);
      /* ぜんぶ英語に置き換えられた語だけ使う（「サンタテルミー」を中途半端に
         「sun タ tell me」のような壊れた検索語にしないため） */
      if (seg.matched && seg.leftover === 0) {
        any = true;
        fullParts.push(' ' + seg.text + ' ');
        kanaParts.push(seg.text);
      } else {
        fullParts.push(m[0]);
      }
      last = m.index + m[0].length;
    }
    fullParts.push(text.slice(last));
    if (!any) { return null; }
    return {
      full: trim(fullParts.join('').replace(/\s+/g, ' ')),
      kanaOnly: trim(kanaParts.join(' '))
    };
  }

  /* カタカナ以外に漢字・ひらがな・ハングルが残っているか（日本語の曲名まじりのとき） */
  function hasJapaneseOutsideKatakana(text) {
    var rest = halfWidthText(text).replace(/[\u30a0-\u30ff\u30fc]+/g, '');
    return /[\u3040-\u309f\u3400-\u9fff\uac00-\ud7af]/.test(rest);
  }

  function buildMusicQueryForms(q) {
    var forms = [];
    var seen = {};
    var exp;
    function add(text, kind) {
      var tokens = splitQueryTokens(text);
      var key;
      if (!tokens.length) { return; }
      key = tokens.join(' ');
      if (seen[key]) { return; }
      seen[key] = true;
      forms.push({ text: String(text), kind: kind, tokens: tokens });
    }
    add(q, 'original');
    exp = expandKanaInQuery(q);
    if (exp) {
      if (compactMatch(exp.full) !== compactMatch(q)) { add(exp.full, 'english'); }
      /* カタカナ部分だけの形は、それ以外が英字・数字のときだけ使う（「青春アミーゴ」で「amigo」だけにしない） */
      if (exp.kanaOnly && compactMatch(exp.kanaOnly) !== compactMatch(exp.full) && !hasJapaneseOutsideKatakana(q)) { add(exp.kanaOnly, 'kana'); }
    }
    return forms;
  }

  function hasKatakana(text) {
    return /[\u30a0-\u30ff]/.test(String(text || ''));
  }

  /* 入力から「かけて」「流して」「の曲」などの頼み言葉を落として曲名・アーティスト名だけにする。
     （モーダルの検索BOXでも「サンタテルミーかけて」「青春アミーゴかけて」がそのまま使えるように） */
  function cleanMusicSearchQuery(rawText) {
    var q = trim(rawText);
    var qLower;
    var prefixes = ['ねえ', 'あのう', 'あのさ', 'あのー', 'ちょっと', 'お願い', 'おねがい', 'please'];
    var suffixes = [
      'かけてよ', 'かけて', '流してよ', '流して', 'ながして', '再生して', 'さいせいして',
      '鳴らして', 'ならして', '聞かせて', '聴かせて', '聞きたい', '聴きたい', '再生',
      'の曲', 'の音楽', 'のミュージック', 'のうた', '一曲', 'いっきょく', '1曲', 'bgm', '作業用',
      'おすすめ', 'オススメ', 'って', 'っていう', 'という', '曲', '音楽', 'ミュージック', 'を', 'の'
    ];
    var i;
    var changed;
    if (!q) { return ''; }
    q = trim(q.replace(/[、。,.!！?？「」『』"'`]/g, ' ').replace(/\s+/g, ' '));
    qLower = q.toLowerCase();
    for (i = 0; i < prefixes.length; i++) {
      if (qLower.length > prefixes[i].length + 1 && qLower.indexOf(prefixes[i]) === 0) {
        q = trim(q.slice(prefixes[i].length));
        break;
      }
    }
    changed = true;
    while (changed) {
      changed = false;
      qLower = q.toLowerCase();
      for (i = 0; i < suffixes.length; i++) {
        if (q.length > suffixes[i].length && qLower.slice(-suffixes[i].length) === suffixes[i]) {
          q = trim(q.slice(0, q.length - suffixes[i].length));
          changed = true;
          break;
        }
      }
    }
    return trim(q.replace(/\s+/g, ' '));
  }

  function scoreTrackRelevance(forms, queryTextLower, track) {
    var titleTokens = splitQueryTokens(track.title || '');
    var titleKeys = [];
    var titleN = compactMatch(track.title || '');
    var artistN = compactMatch(track.artist || '');
    var albumN = compactMatch(track.album || '');
    var best = 0;
    var i;
    var j;
    var k;
    var f;
    var hit;
    var tk;
    var base;
    var formCompact;
    var jpMissing;
    for (k = 0; k < titleTokens.length; k++) { titleKeys.push(compactMatch(titleTokens[k])); }
    for (i = 0; i < forms.length; i++) {
      f = forms[i];
      if (!f.tokens.length) { continue; }
      hit = 0;
      jpMissing = false;
      formCompact = compactMatch(f.text);
      for (j = 0; j < f.tokens.length; j++) {
        tk = compactMatch(f.tokens[j]);
        if (!tk) { continue; }
        if (titleKeys.indexOf(tk) !== -1) {
          hit += 1;
        } else if (formCompact.length >= 3 && titleN === formCompact) {
          hit += 1;
        } else if (!/[0-9a-z]/.test(tk) && tk.length >= 2 && titleN.indexOf(tk) !== -1) {
          /* 日本語は分かち書きされないので部分一致は弱めに数える（「レモン」が「レモンパイ」に当たるのを防ぐ） */
          hit += 0.65;
        } else if (artistN.indexOf(tk) !== -1) {
          hit += 1;
        } else if (tk.length >= 3 && albumN.indexOf(tk) !== -1 && !isJapaneseToken(tk)) {
          hit += 0.1;
        } else if (isJapaneseToken(tk)) {
          /* 曲名・アーティストに日本語の語が1つも無い＝別の曲（例:「安室奈美恵」で他人の曲は拾わない） */
          jpMissing = true;
        }
      }
      if (jpMissing) { continue; }
      base = hit / f.tokens.length;
      if (base > best) { best = base; }
    }
    if (best <= 0) { return 0; }
    if (MUSIC_VARIANT_RE.test(String(track.title || '') + ' ' + String(track.album || '')) && !MUSIC_VARIANT_RE.test(queryTextLower)) {
      best = best * 0.5;
    }
    return best;
  }

  function titleWordCount(track) {
    return splitQueryTokens(track.title || '').length;
  }

  /* iTunes に原曲が無い（カバー・カラオケ・オルゴール版だけ）のとき、曲名に書かれる
     「(原曲歌手:修二と彰)」「(オリジナルアーティスト:修二と彰)」「(Originally performed by 修二と彰)」
     から原曲アーティスト名を拾う（ジャニーズ等のiTunes非配信曲の手がかり）。 */
  var MUSIC_ORIGINAL_HINT_RES = [
    /原曲(?:歌手|アーティスト|アーチスト)?\s*[:：]\s*([^)）\]】]+)/,
    /オリジナルアーティスト\s*[:：]\s*([^)）\]】]+)/,
    /original\s*artist\s*[:：]\s*([^)）\]】]+)/i,
    /original(?:ly)?\s+(?:performed|recorded)\s+by\s+([^)）\]】]+)/i
  ];

  function collectOriginalArtistHints(tracks) {
    var out = [];
    var i;
    var k;
    var hay;
    var m;
    var name;
    if (!tracks || !tracks.length) { return out; }
    for (i = 0; i < tracks.length; i++) {
      hay = String(tracks[i].title || '') + ' ' + String(tracks[i].album || '');
      for (k = 0; k < MUSIC_ORIGINAL_HINT_RES.length; k++) {
        m = hay.match(MUSIC_ORIGINAL_HINT_RES[k]);
        if (m && m[1]) {
          name = trim(m[1]);
          if (name && out.indexOf(name) === -1) { out.push(name); }
        }
      }
    }
    return out;
  }

  function hintHitCount(track, hints) {
    var i;
    var hay;
    var key;
    var hit = 0;
    if (!hints || !hints.length) { return 0; }
    hay = compactMatch(String(track.title || '') + ' ' + String(track.artist || '') + ' ' + String(track.album || ''));
    for (i = 0; i < hints.length; i++) {
      key = compactMatch(hints[i]);
      if (key && hay.indexOf(key) !== -1) { hit += 1; }
    }
    return hit;
  }

  /* iTunes の結果と mokori のサーバー音源（Bilibili等・そのままフル尺再生できる）をまとめて採点。
     同点なら、フル尺をすぐ再生できるもの → 原曲アーティスト名がタイトルにあるもの を上位にする。 */
  function mergeServerFirstTracks(baseTracks, serverTracks, forms, queryTextLower, hints, limit) {
    var pool = [];
    var seen = {};
    var scored = [];
    var out = [];
    var max = limit || 20;
    var i;
    var t;
    var key;
    var s;
    function push(track) {
      if (!track) { return; }
      key = compactMatch(track.artist || '') + '|' + compactMatch(track.title || '');
      if (!key || seen[key]) { return; }
      seen[key] = true;
      pool.push(track);
    }
    if (baseTracks) { for (i = 0; i < baseTracks.length; i++) { push(baseTracks[i]); } }
    if (serverTracks) { for (i = 0; i < serverTracks.length; i++) { push(serverTracks[i]); } }
    for (i = 0; i < pool.length; i++) {
      t = pool[i];
      s = scoreTrackRelevance(forms, queryTextLower, t);
      if (s < MUSIC_MATCH_MIN) { continue; }
      scored.push({
        track: t,
        score: s,
        full: t.fullUrl ? 1 : 0,
        hint: hintHitCount(t, hints),
        words: titleWordCount(t),
        idx: i
      });
    }
    scored.sort(function (a, b) {
      if (Math.abs(b.score - a.score) > 0.001) { return b.score - a.score; }
      if (a.full !== b.full) { return b.full - a.full; }
      if (a.hint !== b.hint) { return b.hint - a.hint; }
      if (a.words !== b.words) { return a.words - b.words; }
      return a.idx - b.idx;
    });
    for (i = 0; i < scored.length && out.length < max; i++) { out.push(scored[i].track); }
    return out;
  }

  function cleanAiQuery(text) {
    var t = trim(String(text === null || typeof text === 'undefined' ? '' : text).split(/[\r\n]/)[0]);
    var arrow;
    t = t.replace(/^[「『"'`]+|[」』"'`]+$/g, '');
    arrow = t.lastIndexOf('→');
    if (arrow !== -1) { t = t.slice(arrow + 1); }
    arrow = t.lastIndexOf('->');
    if (arrow !== -1) { t = t.slice(arrow + 2); }
    t = t.replace(/^[「『"'`]+|[」』"'`]+$/g, '');
    t = trim(t.replace(/\s+/g, ' '));
    if (!t || t.length > 60) { return ''; }
    if (/(です|ます|英語|変換|直して|直す|入力|出力|検索語|回答)/.test(t)) { return ''; }
    if (!/[A-Za-z]{2,}/.test(t)) { return ''; }
    return t;
  }

  /* フル尺URLの短時間キャッシュ（同じ曲を次に流すときは /api/music/full を待たない） */
  var FULL_CACHE_KEY = 'dtabDeskAi.fullUrlCache';
  var FULL_CACHE_TTL_MS = 3 * 60 * 60 * 1000;

  function fullCacheId(track) {
    return compactMatch(track.artist || '') + '|' + compactMatch(track.title || '') + '|' + String(Math.round((track.durationMs || 0) / 1000));
  }

  function fullCacheLoad() {
    var raw = storageGet(FULL_CACHE_KEY);
    var data;
    if (!raw) { return {}; }
    try { data = JSON.parse(raw); } catch (e) { return {}; }
    if (!data || typeof data !== 'object') { return {}; }
    return data;
  }

  function fullCacheGet(track) {
    var data = fullCacheLoad();
    var hit = data[fullCacheId(track)];
    if (hit && hit.url && (Date.now() - (hit.at || 0)) < FULL_CACHE_TTL_MS) {
      return String(hit.url);
    }
    return '';
  }

  function fullCacheSet(track, url) {
    var data = fullCacheLoad();
    var id = fullCacheId(track);
    var keys = [];
    var k;
    data[id] = { url: String(url), at: Date.now() };
    for (k in data) {
      if (Object.prototype.hasOwnProperty.call(data, k)) { keys.push(k); }
    }
    if (keys.length > 40) {
      keys.sort(function (a, b) { return (data[a].at || 0) - (data[b].at || 0); });
      for (k = 0; k < keys.length - 40; k++) { delete data[keys[k]]; }
    }
    storageSet(FULL_CACHE_KEY, JSON.stringify(data));
  }

  function fullCacheRemove(track) {
    var data = fullCacheLoad();
    var id = fullCacheId(track);
    if (Object.prototype.hasOwnProperty.call(data, id)) {
      delete data[id];
      storageSet(FULL_CACHE_KEY, JSON.stringify(data));
    }
  }

  /* Render の無料サーバーは15分無通信で眠る（復帰に約50秒）。開いている間は
     9分おきに起こしておき、曲を頼んだ瞬間に待たされないようにする。 */
  function pingServerQuietly(url) {
    var xhr;
    try {
      xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      try { xhr.timeout = 20000; } catch (e1) {}
      xhr.send();
    } catch (e) {
      /* ignore */
    }
  }

  function warmServers() {
    pingServerQuietly(MEDIA_API_BASE + '/api/health');
    pingServerQuietly(MUSIC_API_BASE + '/api/health');
  }

  var webAudio = {
    el: null,
    mode: 'bgm',
    list: [],
    index: -1,
    current: null,
    sourceKind: '',
    statusText: '',
    loading: false,
    token: 0,
    loadTimer: null,
    triedProxy: false,
    lastArt: null,
    lastQuery: '',
    results: [],
    searching: false,
    routed: false,
    plainOnly: false,
    sourceNode: null,
    webComp: null,
    webGain: null
  };

  /* 音量スライダーと自動音量調整（ラウドネス均一化）
     - 内蔵Lo-Fiも <audio> も同じ出力にも通す（audio.outGain がユーザー音量）。
     - <audio> は CORS 対応の音源だけを createMediaElementSource 経由にする。
       CORS 非対応でも絶対に無音にならないよう、失敗時は素の <audio> に切り替える。 */
  function corsMediaUrl(url) {
    var u = String(url || '');
    if (!u) { return ''; }
    if (u.indexOf(MEDIA_API_BASE) === 0 || u.indexOf(MUSIC_API_BASE) === 0) { return u; }
    if (u.indexOf('https://audio-ssl.itunes.apple.com/') === 0) { return u; }
    return MEDIA_API_BASE + '/api/music/stream?url=' + encodeURIComponent(u);
  }

  function updateVolumeUI() {
    var inputs = queryAll('.js-music-volume');
    var labels = queryAll('.js-music-volume-val');
    var pct = Math.round(state.volume * 100);
    var i;
    for (i = 0; i < inputs.length; i++) {
      try { inputs[i].value = String(pct); } catch (e) {}
    }
    for (i = 0; i < labels.length; i++) {
      labels[i].textContent = pct + '%';
    }
  }

  function applyVolume(save) {
    var v = Number(state.volume);
    if (isNaN(v)) { v = 0.8; }
    if (v < 0) { v = 0; }
    if (v > 1) { v = 1; }
    state.volume = v;
    if (audio && audio.outGain && audio.outGain.gain) {
      try { audio.outGain.gain.value = v; } catch (e) {}
    }
    if (webAudio.el && !webAudio.routed && typeof webAudio.el.volume !== 'undefined') {
      try { webAudio.el.volume = v; } catch (e2) {}
    }
    if (save) {
      storageSet(STORAGE_KEYS.volume, String(Math.round(v * 100)));
    }
    updateVolumeUI();
  }

  function xhrGetJson(url, timeoutMs, callback) {
    var xhr;
    var finished = false;
    var guard = null;

    function done(err, data) {
      if (finished) {
        return;
      }
      finished = true;
      if (guard) {
        clearTimeout(guard);
        guard = null;
      }
      callback(err, data);
    }

    try {
      xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
    } catch (e) {
      done({ message: 'open' }, null);
      return;
    }
    try { xhr.timeout = timeoutMs || 9000; } catch (e1) {}
    xhr.onreadystatechange = function () {
      var data = null;
      if (xhr.readyState !== 4) {
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try { data = JSON.parse(xhr.responseText); } catch (e2) { data = null; }
        if (data) {
          done(null, data);
        } else {
          done({ message: 'parse' }, null);
        }
      } else {
        done({ message: 'http', status: xhr.status }, null);
      }
    };
    xhr.onerror = function () { done({ message: 'network' }, null); };
    xhr.ontimeout = function () { done({ message: 'timeout' }, null); };
    xhr.onabort = function () { done({ message: 'abort' }, null); };
    guard = setTimeout(function () { done({ message: 'timeout' }, null); }, (timeoutMs || 9000) + 1500);
    try {
      xhr.send();
    } catch (e3) {
      done({ message: 'send' }, null);
    }
  }

  function normalizeMusicTrack(raw) {
    var title;
    var artist;
    var album;
    var artwork;
    var previewUrl;
    var durationMs;
    var fullUrl = '';

    if (!raw || typeof raw !== 'object') {
      return null;
    }
    title = trim(raw.title || raw.trackName || '');
    artist = trim(raw.artist || raw.artistName || '');
    album = trim(raw.album || raw.collectionName || '');
    artwork = trim(raw.artwork || raw.artworkUrl || raw.artworkUrl100 || '');
    previewUrl = trim(raw.previewUrl || '');
    durationMs = Number(raw.durationMs || raw.trackTimeMillis || 0) || 0;

    if (raw.fullUrl) {
      fullUrl = String(raw.fullUrl);
      if (fullUrl.indexOf('http') !== 0) {
        fullUrl = MEDIA_API_BASE + fullUrl;
      }
    } else if (raw.source && raw.sourceId) {
      fullUrl = MEDIA_API_BASE + '/api/music/fullfile?src=' + encodeURIComponent(String(raw.source)) + '&id=' + encodeURIComponent(String(raw.sourceId));
    }
    if (artwork && artwork.indexOf('100x100') !== -1) {
      artwork = artwork.replace('100x100', '600x600');
    }
    if (!title && !previewUrl && !fullUrl) {
      return null;
    }
    return {
      title: title || '曲名なし',
      artist: artist,
      album: album,
      artwork: artwork,
      previewUrl: previewUrl,
      durationMs: durationMs,
      fullUrl: fullUrl
    };
  }

  function parseMusicTracks(data) {
    var arr;
    var out = [];
    var seen = {};
    var i;
    var t;
    var key;

    if (!data) {
      return out;
    }
    arr = data.tracks || data.results;
    if (!arr || !arr.length) {
      return out;
    }
    for (i = 0; i < arr.length && out.length < 30; i++) {
      t = normalizeMusicTrack(arr[i]);
      if (!t) {
        continue;
      }
      if (!t.previewUrl && !t.fullUrl) {
        continue;
      }
      key = (t.artist + '|' + t.title).toLowerCase().replace(/\s+/g, '');
      if (seen[key]) {
        continue;
      }
      seen[key] = true;
      out.push(t);
    }
    return out;
  }

  function fetchItunesTracks(term, timeoutMs, callback) {
    var url = ITUNES_SEARCH_URL + '?term=' + encodeURIComponent(term) + '&country=jp&entity=song&limit=25';
    xhrGetJson(url, timeoutMs || 5000, function (err, data) {
      if (err || !data) {
        callback(err || { message: 'empty' }, []);
        return;
      }
      callback(null, parseMusicTracks(data));
    });
  }

  function fetchMokoriSearch(query, callback) {
    var q = trim(query);
    var hosts = [MUSIC_API_BASE, MEDIA_API_BASE];
    var idx = 0;
    if (!q) { callback({ message: 'empty' }, []); return; }
    function tryNext(lastErr) {
      var url;
      if (idx >= hosts.length) {
        callback(lastErr || { message: 'no-results' }, []);
        return;
      }
      url = hosts[idx] + '/api/music/search?q=' + encodeURIComponent(q);
      idx += 1;
      xhrGetJson(url, 9000, function (err, data) {
        var tracks;
        if (err || !data) {
          tryNext(err);
          return;
        }
        tracks = parseMusicTracks(data);
        if (!tracks.length) {
          tryNext({ message: 'no-results' });
          return;
        }
        callback(null, tracks);
      });
    }
    tryNext(null);
  }

  function rankTracks(tracks, forms, queryTextLower, limit) {
    var scored = [];
    var out = [];
    var i;
    var t;
    var s;
    var max = limit || 20;
    if (!tracks || !tracks.length) { return out; }
    for (i = 0; i < tracks.length; i++) {
      t = tracks[i];
      if (!t) { continue; }
      s = scoreTrackRelevance(forms, queryTextLower, t);
      if (s >= MUSIC_MATCH_MIN) {
        scored.push({ track: t, score: s, idx: i });
      }
    }
    scored.sort(function (a, b) {
      if (Math.abs(b.score - a.score) > 0.001) { return b.score - a.score; }
      var af = a.track.fullUrl ? 1 : 0;
      var bf = b.track.fullUrl ? 1 : 0;
      if (af !== bf) { return bf - af; }
      var ae = titleWordCount(a.track);
      var be = titleWordCount(b.track);
      if (ae !== be) { return ae - be; }
      return a.idx - b.idx;
    });
    for (i = 0; i < scored.length && out.length < max; i++) {
      out.push(scored[i].track);
    }
    return out;
  }

  function searchItunesTerms(terms, forms, queryTextLower, callback) {
    var results = [];
    var doneCount = 0;
    var total = terms.length;
    var i;
    if (!total) {
      callback({ message: 'empty' }, []);
      return;
    }
    function onOne(termIndex, err, tracks) {
      results[termIndex] = tracks || [];
      doneCount += 1;
      if (doneCount < total) { return; }
      var pool = [];
      var seen = {};
      var ti;
      var k;
      var tr;
      var key;
      var scored = [];
      var sc;
      var out = [];
      for (ti = 0; ti < total; ti++) {
        for (k = 0; k < results[ti].length; k++) {
          tr = results[ti][k];
          key = compactMatch(tr.artist) + '|' + compactMatch(tr.title);
          if (seen[key]) { continue; }
          seen[key] = true;
          pool.push({ track: tr, prio: ti, idx: k });
        }
      }
      for (k = 0; k < pool.length; k++) {
        sc = scoreTrackRelevance(forms, queryTextLower, pool[k].track);
        if (sc >= MUSIC_MATCH_MIN) {
          scored.push({ track: pool[k].track, score: sc, prio: pool[k].prio, idx: pool[k].idx });
        }
      }
      scored.sort(function (a, b) {
        if (Math.abs(b.score - a.score) > 0.001) { return b.score - a.score; }
        if (a.prio !== b.prio) { return a.prio - b.prio; }
        var ae = titleWordCount(a.track);
        var be = titleWordCount(b.track);
        if (ae !== be) { return ae - be; }
        return a.idx - b.idx;
      });
      for (k = 0; k < scored.length && out.length < 20; k++) {
        out.push(scored[k].track);
      }
      if (out.length) {
        callback(null, out);
      } else {
        callback({ message: 'no-match' }, []);
      }
    }
    for (i = 0; i < total; i++) {
      (function (termIndex, term) {
        fetchItunesTracks(term, 5000, function (err, tracks) {
          onOne(termIndex, err, tracks);
        });
      })(i, terms[i]);
    }
  }

  function requestMusicQueryAI(query, callback) {
    var url = FREE_AI_MUSIC_URL;
    var xhr;
    var guard = null;
    var finished = false;

    function finish(term) {
      if (finished) { return; }
      finished = true;
      if (guard) { clearTimeout(guard); guard = null; }
      callback(term || '');
    }

    if (!url) { finish(''); return; }
    try {
      xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.setRequestHeader('Content-Type', 'application/json');
    } catch (e) {
      finish('');
      return;
    }
    try { xhr.timeout = 7500; } catch (e1) {}
    xhr.onreadystatechange = function () {
      var data = null;
      var term = '';
      if (xhr.readyState !== 4) { return; }
      if (xhr.status >= 200 && xhr.status < 300) {
        try { data = JSON.parse(xhr.responseText); } catch (e2) { data = null; }
        if (data) {
          term = cleanMusicSearchQuery(cleanAiQuery(data.query || data.reply || ''));
          if (term && compactMatch(term) !== compactMatch(query)) {
            finish(term);
            return;
          }
        }
      }
      finish('');
    };
    xhr.onerror = function () { finish(''); };
    xhr.ontimeout = function () { finish(''); };
    guard = setTimeout(function () { finish(''); }, 8500);
    try {
      xhr.send(JSON.stringify({ query: query }));
    } catch (e3) {
      finish('');
    }
  }

  /* 検索の流れ:
     1) 元の語＋カタカナ→英語の辞書展開（例: マイボイスマイライフ→my voice my life）で
        iTunes Search API を直接並列に叩く（約0.3秒・CORS対応）。
     2) 一致する曲が無ければ mokori の検索（安室奈美恵などiTunesに無い曲のサーバー音源）と
        AI によるカタカナ→英語の補正を並行で試す。
     3) どの結果もクエリとの一致度がしきい値未満なら採用しない（別の曲を流さない）。 */
  var musicSearchCache = {};

  function smartSearchMusic(query, callback) {
    var q = cleanMusicSearchQuery(trim(query));
    var cacheKey;
    var cached;
    var forms;
    var baseTerms = [];
    var i;
    var f;
    var queryTextLower;

    if (!q) {
      callback({ message: 'empty' }, [], {});
      return;
    }
    cacheKey = compactMatch(q);
    cached = musicSearchCache[cacheKey];
    if (cached && (Date.now() - cached.at) < 60 * 60 * 1000) {
      callback(null, cached.tracks, cached.meta);
      return;
    }
    forms = buildMusicQueryForms(q);
    if (!forms.length) {
      callback({ message: 'no-query' }, [], {});
      return;
    }
    baseTerms.push(q);
    for (i = 0; i < forms.length; i++) {
      f = forms[i];
      if (f.kind !== 'original' && baseTerms.indexOf(f.text) === -1) {
        baseTerms.push(f.text);
      }
    }
    if (baseTerms.length > 3) { baseTerms = baseTerms.slice(0, 3); }
    queryTextLower = (q + ' ' + baseTerms.join(' ')).toLowerCase();

    function done(err, tracks, meta) {
      if (!err && tracks && tracks.length) {
        musicSearchCache[cacheKey] = { at: Date.now(), tracks: tracks, meta: meta || {} };
      }
      callback(err, tracks || [], meta || {});
    }

    searchItunesTerms(baseTerms, forms, queryTextLower, function (err1, matched1) {
      if (matched1 && matched1.length) {
        var hints = collectOriginalArtistHints(matched1);
        if (!hints.length) {
          done(null, matched1, { usedTerm: baseTerms[0], source: 'itunes' });
          return;
        }
        /* iTunes に原曲が無くカバー・カラオケ版しか返らないとき（ジャニーズ等の定番曲）は、
           mokori のサーバー音源（Bilibili等）から原曲のフル尺を探して上位に出す */
        fetchMokoriSearch(q, function (err2, tracks2) {
          var merged = null;
          if (!err2 && tracks2 && tracks2.length) {
            merged = mergeServerFirstTracks(matched1, tracks2, forms, queryTextLower, hints);
          }
          if (merged && merged.length) {
            done(null, merged, { usedTerm: baseTerms[0], source: 'itunes+mokori', originalArtist: hints[0] });
          } else {
            done(null, matched1, { usedTerm: baseTerms[0], source: 'itunes' });
          }
        });
        return;
      }

      var settled = false;
      var pending = 0;

      function settle(err, tracks, meta) {
        if (settled) { return; }
        if (tracks && tracks.length) {
          settled = true;
          done(null, tracks, meta);
          return;
        }
        pending -= 1;
        if (pending <= 0) {
          settled = true;
          done({ message: 'no-results' }, [], {});
        }
      }

      /* mokori の検索（iTunesに出ない配信停止曲などのサーバー音源） */
      pending += 1;
      fetchMokoriSearch(q, function (err2, tracks2) {
        if (settled) { return; }
        settle(null, rankTracks(tracks2, forms, queryTextLower), { usedTerm: q, source: 'mokori' });
      });

      /* カタカナが残っていて iTunes でも mokori でも当たらないときだけ AI 補正へ */
      if (hasKatakana(q) && FREE_AI_MUSIC_URL) {
        pending += 1;
        requestMusicQueryAI(q, function (aiTerm) {
          if (settled) { return; }
          if (!aiTerm) {
            settle({ message: 'no-ai' }, [], {});
            return;
          }
          var aiForms = forms.concat(buildMusicQueryForms(aiTerm));
          var aiLower = queryTextLower + ' ' + aiTerm.toLowerCase();
          searchItunesTerms([aiTerm], aiForms, aiLower, function (err3, matched3) {
            if (settled) { return; }
            if (matched3 && matched3.length) {
              settle(null, matched3, { usedTerm: aiTerm, source: 'itunes-ai' });
              return;
            }
            fetchMokoriSearch(aiTerm, function (err4, tracks4) {
              if (settled) { return; }
              settle(null, rankTracks(tracks4, aiForms, aiLower), { usedTerm: aiTerm, source: 'mokori-ai' });
            });
          });
        });
      }
    });
  }

  function searchMusic(query, callback) {
    smartSearchMusic(query, callback);
  }

  function warmMediaServer() {
    var xhr;
    try {
      xhr = new XMLHttpRequest();
      xhr.open('GET', MEDIA_API_BASE + '/api/health', true);
      xhr.send();
    } catch (e) {
      /* ignore */
    }
  }

  function requestFullSource(track, callback) {
    var qs;
    if (!track) {
      callback('');
      return;
    }
    qs = 'artist=' + encodeURIComponent(track.artist || '') +
      '&title=' + encodeURIComponent(track.title || '') +
      '&album=' + encodeURIComponent(track.album || '') +
      '&duration=' + encodeURIComponent(String(Math.round((track.durationMs || 0) / 1000)));
    xhrGetJson(MEDIA_API_BASE + '/api/music/full?' + qs, 8000, function (err, data) {
      var url;
      if (err || !data || !data.ok || !data.url) {
        callback('');
        return;
      }
      url = String(data.url);
      if (url.indexOf('http') !== 0) {
        url = MEDIA_API_BASE + url;
      }
      fullCacheSet(track, url);
      callback(url);
    });
  }

  function clearWebLoadTimer() {
    if (webAudio.loadTimer) {
      clearTimeout(webAudio.loadTimer);
      webAudio.loadTimer = null;
    }
  }

  function attachWebAudioHandlers(el) {
    el.onplaying = function () {
      webAudio.loading = false;
      webAudio.statusText = '';
      clearWebLoadTimer();
      updateMusicUI();
    };
    el.onended = function () {
      if (webAudio.mode !== 'web') {
        return;
      }
      playWebIndex(webAudio.index + 1);
    };
    el.onerror = function () {
      if (webAudio.mode === 'web' && webAudio.current && webAudio.sourceKind) {
        handleWebSourceProblem(webAudio.token);
      }
    };
  }

  function createWebAudioElement() {
    var el = document.createElement('audio');
    el.preload = 'auto';
    try { el.setAttribute('playsinline', ''); } catch (e1) {}
    el.style.display = 'none';
    attachWebAudioHandlers(el);
    try {
      document.body.appendChild(el);
    } catch (e2) {}
    return el;
  }

  function setupWebAudioRouting(el) {
    var src;
    var comp = null;
    var gain;
    if (webAudio.routed) { return true; }
    if (webAudio.plainOnly) { return false; }
    try {
      if (!ensureAudio() || !audio.ctx) { return false; }
      if (typeof audio.ctx.createMediaElementSource !== 'function') { return false; }
      try { el.crossOrigin = 'anonymous'; } catch (e0) {}
      try { el.setAttribute('crossorigin', 'anonymous'); } catch (e0b) {}
      src = audio.ctx.createMediaElementSource(el);
      gain = audio.ctx.createGain();
      gain.gain.value = 1.0;
      if (typeof audio.ctx.createDynamicsCompressor === 'function') {
        comp = audio.ctx.createDynamicsCompressor();
        /* 大きい音だけを抑える（小さい曲はそのまま）。急な爆音・曲ごとの音量差をならす。 */
        comp.threshold.value = -20;
        comp.knee.value = 20;
        comp.ratio.value = 12;
        comp.attack.value = 0.003;
        comp.release.value = 0.25;
        src.connect(comp);
        comp.connect(gain);
      } else {
        src.connect(gain);
      }
      if (audio.outGain) {
        gain.connect(audio.outGain);
      } else {
        gain.connect(audio.ctx.destination);
      }
      webAudio.sourceNode = src;
      webAudio.webComp = comp;
      webAudio.webGain = gain;
      webAudio.routed = true;
      return true;
    } catch (e) {
      webAudio.routed = false;
      try { el.removeAttribute('crossorigin'); } catch (e1) {}
      return false;
    }
  }

  function ensureWebAudio() {
    var el;
    if (webAudio.el) {
      return webAudio.el;
    }
    try {
      el = createWebAudioElement();
    } catch (e) {
      return null;
    }
    webAudio.el = el;
    setupWebAudioRouting(el);
    return el;
  }

  /* CORS や Web Audio の不具合で無音になりそうなときは、素の <audio> に切り替える */
  function switchToPlainAudio() {
    var old = webAudio.el;
    var el;
    if (old) {
      try { old.pause(); } catch (e) {}
      try { old.onplaying = null; old.onended = null; old.onerror = null; } catch (e1) {}
    }
    webAudio.routed = false;
    webAudio.plainOnly = true;
    webAudio.sourceNode = null;
    webAudio.webComp = null;
    webAudio.webGain = null;
    try {
      el = createWebAudioElement();
      try { el.removeAttribute('crossorigin'); } catch (e2) {}
      webAudio.el = el;
    } catch (e3) {
      /* keep old element */
    }
  }

  function safeAudioPlay(el) {
    var result;
    if (!el) {
      return false;
    }
    try {
      result = el.play();
    } catch (e) {
      webAudio.loading = false;
      webAudio.statusText = '再生ボタンを押してね';
      updateMusicUI();
      return false;
    }
    if (result && typeof result.catch === 'function') {
      result.catch(function () {
        if (webAudio.mode === 'web') {
          webAudio.loading = false;
          webAudio.statusText = '▶を押して再生してね';
          updateMusicUI();
        }
      });
    }
    return true;
  }

  function stopWebAudio() {
    clearWebLoadTimer();
    if (webAudio.el) {
      try { webAudio.el.pause(); } catch (e) {}
    }
    webAudio.token += 1;
    webAudio.loading = false;
    webAudio.sourceKind = '';
    webAudio.statusText = '';
  }

  function startWebSource(url, kind, token) {
    var el = webAudio.el;
    var timeoutMs;
    if (!el || token !== webAudio.token) {
      return;
    }
    webAudio.sourceKind = kind;
    webAudio.loading = true;
    webAudio.statusText = kind === 'full' ? '読み込み中…' : '試聴を読み込み中…';
    clearWebLoadTimer();
    try { el.pause(); } catch (e) {}
    if (webAudio.routed) {
      try { el.volume = 1; } catch (eVol) {}
      try { el.src = corsMediaUrl(url); } catch (e1) {}
      resumeAudio();
    } else {
      try { el.volume = state.volume; } catch (eVol2) {}
      try { el.src = url; } catch (e1) {}
    }
    try { el.load(); } catch (e2) {}
    timeoutMs = kind === 'full' ? 12000 : 10000;
    webAudio.loadTimer = setTimeout(function () {
      if (token !== webAudio.token) {
        return;
      }
      handleWebSourceProblem(token);
    }, timeoutMs);
    safeAudioPlay(el);
    updateMusicUI();
  }

  function fallbackToPreview(token) {
    var track = webAudio.current;
    if (token !== webAudio.token) {
      return;
    }
    if (track && track.previewUrl) {
      startWebSource(track.previewUrl, 'preview', token);
      return;
    }
    webAudio.loading = false;
    webAudio.statusText = '再生できる音源がありません';
    updateMusicUI();
  }

  function handleWebSourceProblem(token) {
    var track = webAudio.current;
    if (token !== webAudio.token || !track) {
      return;
    }
    clearWebLoadTimer();
    if (webAudio.sourceKind === 'full') {
      fullCacheRemove(track);
      if (track.previewUrl) {
        startWebSource(track.previewUrl, 'preview', token);
        return;
      }
      webAudio.loading = false;
      webAudio.statusText = '再生できませんでした';
      updateMusicUI();
      return;
    }
    if (webAudio.sourceKind === 'preview' && !webAudio.triedProxy && track.previewUrl) {
      webAudio.triedProxy = true;
      startWebSource(MEDIA_API_BASE + '/api/music/stream?url=' + encodeURIComponent(track.previewUrl), 'previewProxy', token);
      return;
    }
    /* Web Audio 経由（CORS）で無音・失敗する端末は、素の <audio> で鳴らし直す */
    if (webAudio.routed && track.previewUrl) {
      switchToPlainAudio();
      startWebSource(track.previewUrl, 'preview', token);
      return;
    }
    webAudio.loading = false;
    webAudio.statusText = '再生できませんでした';
    updateMusicUI();
  }

  function playWebIndex(index) {
    var list = webAudio.list;
    var track;
    var token;

    if (!list || !list.length) {
      return false;
    }
    index = ((index % list.length) + list.length) % list.length;
    if (!ensureWebAudio()) {
      return false;
    }
    if (audio.playing) {
      pauseMusic();
    }
    webAudio.mode = 'web';
    webAudio.index = index;
    webAudio.current = list[index];
    track = webAudio.current;
    webAudio.token += 1;
    token = webAudio.token;
    webAudio.loading = true;
    webAudio.triedProxy = false;
    webAudio.sourceKind = '';
    webAudio.statusText = track.fullUrl ? '読み込み中…' : 'フル尺を探しています…';
    clearWebLoadTimer();
    updateMusicUI();

    if (track.fullUrl) {
      startWebSource(track.fullUrl, 'full', token);
      return true;
    }
    if (track.artist || track.title) {
      var cachedFull = fullCacheGet(track);
      if (cachedFull) {
        startWebSource(cachedFull, 'full', token);
        return true;
      }
      requestFullSource(track, function (fullUrl) {
        if (token !== webAudio.token) {
          return;
        }
        if (fullUrl) {
          startWebSource(fullUrl, 'full', token);
        } else {
          fallbackToPreview(token);
        }
      });
      return true;
    }
    fallbackToPreview(token);
    return true;
  }

  function playBgmIndex(index) {
    var count = AUDIO_TRACKS.length;
    stopWebAudio();
    webAudio.mode = 'bgm';
    webAudio.current = null;
    audio.trackIndex = ((index % count) + count) % count;
    audio.elapsedBase = 0;
    audio.step = 0;
    if (audio.ctx) {
      audio.startedAt = audio.ctx.currentTime;
      audio.nextNoteTime = audio.ctx.currentTime + 0.08;
    }
    if (!audio.playing) {
      return startMusic();
    }
    updateMusicUI();
    return true;
  }

  function skipMusic(delta) {
    if (webAudio.mode === 'web' && webAudio.list.length) {
      playWebIndex(webAudio.index + delta);
      return;
    }
    changeTrack(delta, audio.playing);
  }

  function isMusicPlaying() {
    if (webAudio.mode === 'web' && webAudio.el) {
      return !webAudio.el.paused && !webAudio.el.ended;
    }
    return audio.playing;
  }

  function stopAnyMusic() {
    var stopped = false;
    if (webAudio.mode === 'web' && webAudio.el && !webAudio.el.paused) {
      try { webAudio.el.pause(); } catch (e) {}
      stopped = true;
    }
    if (audio.playing) {
      pauseMusic();
      stopped = true;
    }
    updateMusicUI();
    return stopped;
  }

  function currentMediaTitle() {
    if (webAudio.mode === 'web' && webAudio.current) {
      if (webAudio.current.artist) {
        return webAudio.current.title + '（' + webAudio.current.artist + '）';
      }
      return webAudio.current.title;
    }
    return currentTrack().title;
  }

  function updateMusicArtwork(url) {
    var imgs;
    var cards;
    var i;
    if (webAudio.lastArt === url) {
      return;
    }
    webAudio.lastArt = url;
    imgs = queryAll('.js-music-art');
    for (i = 0; i < imgs.length; i++) {
      if (url) {
        imgs[i].src = url;
      } else {
        imgs[i].removeAttribute('src');
      }
    }
    cards = queryAll('.js-music-card');
    for (i = 0; i < cards.length; i++) {
      if (url) {
        addClass(cards[i], 'has-art');
      } else {
        removeClass(cards[i], 'has-art');
      }
    }
  }

  function renderMusicResults(tracks) {
    var holder = byId('music-search-results');
    var i;
    var t;
    var btn;
    var img;
    var info;
    var titleEl;
    var artistEl;
    var badge;

    if (!holder) {
      return;
    }
    holder.innerHTML = '';
    if (!tracks || !tracks.length) {
      return;
    }
    for (i = 0; i < tracks.length; i++) {
      (function (idx) {
        t = tracks[idx];
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'music-result';
        img = document.createElement('img');
        img.className = 'music-result-art';
        img.alt = '';
        if (t.artwork) {
          img.src = t.artwork;
        } else {
          img.style.visibility = 'hidden';
        }
        info = document.createElement('span');
        info.className = 'music-result-info';
        titleEl = document.createElement('span');
        titleEl.className = 'music-result-title';
        titleEl.textContent = t.title || '曲名なし';
        artistEl = document.createElement('span');
        artistEl.className = 'music-result-artist';
        artistEl.textContent = (t.artist || '') + (t.album ? ' · ' + t.album : '');
        info.appendChild(titleEl);
        info.appendChild(artistEl);
        badge = document.createElement('span');
        badge.className = 'music-result-badge ' + (t.fullUrl ? 'full' : 'auto');
        badge.textContent = t.fullUrl ? 'フル' : 'おまかせ';
        btn.appendChild(img);
        btn.appendChild(info);
        btn.appendChild(badge);
        on(btn, 'click', function () {
          webAudio.list = tracks;
          playWebIndex(idx);
          closeMusicModal();
          showResponse('「' + (t.title || '') + '」' + (t.artist ? '（' + t.artist + '）' : '') + ' を流すね。', 'MUSIC');
        });
        holder.appendChild(btn);
      })(i);
    }
  }

  function renderBgmList() {
    var holder = byId('music-bgm-list');
    var i;
    var t;
    var btn;
    var titleEl;
    var subEl;

    if (!holder) {
      return;
    }
    holder.innerHTML = '';
    for (i = 0; i < AUDIO_TRACKS.length; i++) {
      (function (idx) {
        t = AUDIO_TRACKS[idx];
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'music-bgm-item';
        titleEl = document.createElement('span');
        titleEl.className = 'music-bgm-title';
        titleEl.textContent = t.title;
        subEl = document.createElement('span');
        subEl.className = 'music-bgm-sub';
        subEl.textContent = t.sub;
        btn.appendChild(titleEl);
        btn.appendChild(subEl);
        on(btn, 'click', function () {
          playBgmIndex(idx);
          closeMusicModal();
          showResponse('作業用BGM「' + t.title + '」を流すね。', 'MUSIC');
        });
        holder.appendChild(btn);
      })(i);
    }
  }

  function openMusicModal() {
    var modal = byId('music-modal');
    if (!modal) {
      return;
    }
    renderBgmList();
    renderMusicResults(webAudio.results);
    warmMediaServer();
    addClass(modal, 'open');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(function () {
      var input = byId('music-search-input');
      if (input && input.focus) {
        try { input.focus(); } catch (e) {}
      }
    }, 60);
  }

  function closeMusicModal() {
    var modal = byId('music-modal');
    if (!modal) {
      return;
    }
    removeClass(modal, 'open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function runMusicModalSearch() {
    var input = byId('music-search-input');
    var note = byId('music-search-note');
    var q = cleanMusicSearchQuery(input ? trim(input.value) : '');

    if (!q) {
      if (note) {
        note.textContent = 'アーティスト名か曲名を入れてね。';
      }
      return;
    }
    webAudio.lastQuery = q;
    webAudio.searching = true;
    webAudio.results = [];
    renderMusicResults([]);
    warmMediaServer();
    if (note) {
      note.textContent = '「' + q + '」を検索中…';
    }
    searchMusic(q, function (err, tracks, meta) {
      webAudio.searching = false;
      if (err || !tracks || !tracks.length) {
        webAudio.results = [];
        renderMusicResults([]);
        if (note) {
          note.textContent = '「' + q + '」は見つからなかったよ。別の名前で試してね。';
        }
        return;
      }
      webAudio.results = tracks;
      renderMusicResults(tracks);
      if (note) {
        note.textContent = tracks.length + '件 見つかったよ。タップで再生。' +
          (meta && meta.usedTerm && compactMatch(meta.usedTerm) !== compactMatch(q) ? '（' + meta.usedTerm + ' で検索）' : '');
      }
    });
  }

  function startSongSearch(query) {
    var q = cleanMusicSearchQuery(trim(query));
    if (!q) {
      return;
    }
    webAudio.lastQuery = q;
    webAudio.searching = true;
    warmMediaServer();
    showResponse('「' + q + '」をさがしているよ…', 'MUSIC');
    searchMusic(q, function (err, tracks, meta) {
      webAudio.searching = false;
      if (err || !tracks || !tracks.length) {
        showResponse('「' + q + '」は見つからなかったよ。別の名前で試してみてね。', 'MUSIC');
        return;
      }
      webAudio.results = tracks;
      renderMusicResults(tracks);
      webAudio.list = tracks;
      playWebIndex(0);
      showResponse('「' + tracks[0].title + '」' + (tracks[0].artist ? '（' + tracks[0].artist + '）' : '') + ' を流すね。', 'MUSIC');
    });
  }

  function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function extractMusicQuery(rawText) {
    var text = trim(rawText);
    var lower;
    var verbs;
    var suffixes;
    var genericList;
    var i;
    var s;
    var hit = '';
    var q;
    var qLower;
    var changed;

    if (!text) {
      return null;
    }
    lower = text.toLowerCase();
    verbs = ['かけてよ', 'かけて', '流してよ', '流して', 'ながして', '再生して', 'さいせいして', '鳴らして', 'ならして', '聞かせて', '聴かせて', '聞きたい', '聴きたい', '再生', 'play'];
    for (i = 0; i < verbs.length; i++) {
      if (lower.indexOf(verbs[i]) !== -1) {
        hit = verbs[i];
        break;
      }
    }
    if (!hit) {
      return null;
    }
    q = text.replace(new RegExp(escapeRegExp(hit), 'gi'), ' ');
    q = q.replace(/[、。,.!！?？「」『』"']/g, ' ');
    q = trim(q.replace(/\s+/g, ' '));
    q = q.replace(/^(ねえ|ね|あのう|あのさ|あの|ちょっと|お願い|おねがい|please)\s*/i, '');
    suffixes = ['の曲', 'の音楽', 'のミュージック', 'のうた', '曲', '音楽', 'ミュージック', 'bgm', '作業用', 'を', 'の', 'って', 'っていう', 'という', 'おすすめ', 'オススメ', '一曲', 'いっきょく', '1曲', 'きいて', '聴いて', '聞いて', 'したい', 'して'];
    changed = true;
    while (changed) {
      changed = false;
      qLower = q.toLowerCase();
      for (s = 0; s < suffixes.length; s++) {
        if (q.length > suffixes[s].length && qLower.slice(-suffixes[s].length) === suffixes[s]) {
          q = trim(q.slice(0, q.length - suffixes[s].length));
          changed = true;
          break;
        }
      }
    }
    q = trim(q);
    if (!q) {
      return { generic: true, query: '' };
    }
    if (containsAny(q, ['タイマー', 'アラーム', '目覚まし', '電話', 'ストップウォッチ', '天気', 'ニュース'])) {
      return { blocked: true };
    }
    qLower = q.toLowerCase();
    genericList = ['なんか', 'なにか', '何か', '適当', 'てきとう', 'おすすめ', 'オススメ', '作業用', 'bgm', '音楽', 'ミュージック', '曲', 'ローファイ', 'ろーふぁい', 'lo-fi', 'lofi', '洋楽', '静か', 'ゆっくり'];
    for (i = 0; i < genericList.length; i++) {
      if (qLower === genericList[i].toLowerCase()) {
        return { generic: true, query: '' };
      }
    }
    return { generic: false, query: q };
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function ensureAudio() {
    var Ctx;
    var delayNode;
    var feedback;
    var wet;

    if (audio.ctx) {
      return true;
    }
    Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      return false;
    }
    try {
      audio.ctx = new Ctx();
      audio.master = audio.ctx.createGain();
      audio.master.gain.value = 0.0001;
      audio.outGain = audio.ctx.createGain();
      audio.outGain.gain.value = state.volume;
      audio.limiter = null;
      try {
        if (typeof audio.ctx.createDynamicsCompressor === 'function') {
          audio.limiter = audio.ctx.createDynamicsCompressor();
          audio.limiter.threshold.value = -14;
          audio.limiter.knee.value = 12;
          audio.limiter.ratio.value = 12;
          audio.limiter.attack.value = 0.003;
          audio.limiter.release.value = 0.25;
          audio.master.connect(audio.limiter);
          audio.limiter.connect(audio.outGain);
        } else {
          audio.master.connect(audio.outGain);
        }
      } catch (eLim) {
        audio.limiter = null;
        audio.master.connect(audio.outGain);
      }
      audio.outGain.connect(audio.ctx.destination);

      audio.bus = audio.ctx.createGain();
      audio.bus.gain.value = 0.84;

      if (audio.ctx.createBiquadFilter) {
        var filter = audio.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1700;
        filter.Q.value = 0.55;
        audio.bus.connect(filter);
        filter.connect(audio.master);
      } else {
        audio.bus.connect(audio.master);
      }

      if (audio.ctx.createDelay) {
        delayNode = audio.ctx.createDelay(1.0);
        delayNode.delayTime.value = 0.32;
        feedback = audio.ctx.createGain();
        feedback.gain.value = 0.26;
        wet = audio.ctx.createGain();
        wet.gain.value = 0.18;
        delayNode.connect(feedback);
        feedback.connect(delayNode);
        delayNode.connect(wet);
        wet.connect(audio.bus);
        audio.delay = delayNode;
      }
      return true;
    } catch (e) {
      audio.ctx = null;
      audio.master = null;
      audio.bus = null;
      audio.delay = null;
      audio.limiter = null;
      audio.outGain = null;
      return false;
    }
  }

  function resumeAudio() {
    if (!audio.ctx) {
      return;
    }
    if (audio.ctx.state === 'suspended' && typeof audio.ctx.resume === 'function') {
      try {
        audio.ctx.resume();
      } catch (e) {
        /* ignore */
      }
    }
  }

  function playTone(midi, start, duration, type, peak, attack, release, sendDelay) {
    var ctx = audio.ctx;
    var osc;
    var gainNode;
    var freq;
    var holdEnd;

    if (!ctx || !audio.bus) {
      return;
    }

    try {
      freq = midiToFreq(midi);
      osc = ctx.createOscillator();
      gainNode = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);

      gainNode.gain.setValueAtTime(0.0001, start);
      gainNode.gain.linearRampToValueAtTime(peak, start + attack);
      holdEnd = start + duration - release;
      if (holdEnd < start + attack) {
        holdEnd = start + attack;
      }
      gainNode.gain.setValueAtTime(peak, holdEnd);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gainNode);
      gainNode.connect(audio.bus);
      if (sendDelay && audio.delay) {
        gainNode.connect(audio.delay);
      }
      osc.start(start);
      osc.stop(start + duration + 0.06);
    } catch (e) {
      /* ignore a failed note */
    }
  }

  function getNoiseBuffer() {
    var length;
    var buffer;
    var data;
    var i;
    if (audio.noiseBuffer) {
      return audio.noiseBuffer;
    }
    try {
      length = Math.floor(audio.ctx.sampleRate * 0.25);
      buffer = audio.ctx.createBuffer(1, length, audio.ctx.sampleRate);
      data = buffer.getChannelData(0);
      for (i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      audio.noiseBuffer = buffer;
      return buffer;
    } catch (e) {
      return null;
    }
  }

  function playHat(time) {
    var ctx = audio.ctx;
    var buffer;
    var src;
    var highpass;
    var gainNode;
    if (!ctx) {
      return;
    }
    try {
      buffer = getNoiseBuffer();
      if (!buffer) {
        return;
      }
      src = ctx.createBufferSource();
      src.buffer = buffer;
      highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 6200;
      gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime(0.0001, time);
      gainNode.gain.linearRampToValueAtTime(0.014, time + 0.006);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, time + 0.07);
      src.connect(highpass);
      highpass.connect(gainNode);
      gainNode.connect(audio.bus);
      src.start(time);
      src.stop(time + 0.09);
    } catch (e) {
      /* ignore */
    }
  }

  function playKick(time) {
    var ctx = audio.ctx;
    var osc;
    var gainNode;
    if (!ctx) {
      return;
    }
    try {
      osc = ctx.createOscillator();
      gainNode = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.14);
      gainNode.gain.setValueAtTime(0.0001, time);
      gainNode.gain.linearRampToValueAtTime(0.095, time + 0.012);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, time + 0.24);
      osc.connect(gainNode);
      gainNode.connect(audio.bus);
      osc.start(time);
      osc.stop(time + 0.26);
    } catch (e) {
      /* ignore */
    }
  }

  function scheduleStep(track, step, time, stepDuration) {
    var barStep = step % 8;
    var barIndex = Math.floor(step / 8);
    var chord = track.chords[barIndex % track.chords.length];
    var i;
    var pattern;
    var noteIndex;
    var bassMidi;
    var slightSwing = time + (barStep % 2 === 1 ? stepDuration * 0.06 : 0);

    if (barStep === 0) {
      for (i = 0; i < chord.length; i++) {
        playTone(chord[0] + chord[i] + 12, time, stepDuration * 8 + 1.15, 'sine', 0.028, 0.65, 1.35, false);
      }
    }

    if (barStep === 0 || barStep === 4) {
      bassMidi = barStep === 0 ? chord[0] : chord[0] + chord[2];
      playTone(bassMidi, slightSwing, stepDuration * 3.1, 'triangle', 0.058, 0.025, 0.7, false);
    }

    pattern = track.melody;
    noteIndex = pattern[step % pattern.length];
    if (noteIndex >= 0) {
      playTone(track.scale[noteIndex % track.scale.length], slightSwing, stepDuration * 2.2, 'sine', 0.044, 0.025, 1.05, true);
    }

    if (track.kick && (barStep === 0 || barStep === 4)) {
      playKick(time);
    }
    if (track.hat && (barStep === 2 || barStep === 6)) {
      playHat(slightSwing);
    }
  }

  function scheduler() {
    var track;
    var stepDuration;
    var guard = 0;
    var ctx;

    if (!audio.playing || !audio.ctx) {
      return;
    }
    ctx = audio.ctx;
    track = AUDIO_TRACKS[audio.trackIndex];
    stepDuration = 60 / track.bpm / 2;

    if (audio.nextNoteTime < ctx.currentTime - 0.5) {
      audio.nextNoteTime = ctx.currentTime + 0.05;
    }

    while (audio.nextNoteTime < ctx.currentTime + 0.34 && guard < 16) {
      scheduleStep(track, audio.step, audio.nextNoteTime, stepDuration);
      audio.step += 1;
      audio.nextNoteTime += stepDuration;
      guard += 1;
    }
  }

  function musicElapsed() {
    if (!audio.ctx) {
      return audio.elapsedBase;
    }
    if (audio.playing) {
      return audio.elapsedBase + (audio.ctx.currentTime - audio.startedAt);
    }
    return audio.elapsedBase;
  }

  function formatClockTime(seconds) {
    var total = Math.floor(seconds);
    var minutes;
    var secs;
    if (total < 0) {
      total = 0;
    }
    minutes = Math.floor(total / 60);
    secs = total % 60;
    return minutes + ':' + pad2(secs);
  }

  function updateMusicUI() {
    var bgmTrack;
    var cur;
    var elapsed;
    var duration;
    var percent;
    var fills;
    var cards;
    var playButtons;
    var title;
    var sub;
    var art;
    var playing;
    var i;

    if (webAudio.mode === 'web' && webAudio.current) {
      cur = webAudio.current;
      if (webAudio.el && webAudio.el.currentTime) {
        elapsed = webAudio.el.currentTime;
      } else {
        elapsed = 0;
      }
      duration = 0;
      if (webAudio.el && webAudio.el.duration && isFinite(webAudio.el.duration) && webAudio.el.duration > 0.5) {
        duration = webAudio.el.duration;
      } else if (cur.durationMs) {
        duration = cur.durationMs / 1000;
      }
      if (!duration || duration < 1) {
        duration = 30;
      }
      playing = !!(webAudio.el && !webAudio.el.paused && !webAudio.el.ended);
      title = cur.title || '曲名なし';
      sub = cur.artist || '';
      if (webAudio.statusText) {
        sub = (sub ? sub + ' · ' : '') + webAudio.statusText;
      } else if (webAudio.sourceKind === 'full') {
        sub = (sub ? sub + ' · ' : '') + 'フル尺';
      } else if (webAudio.sourceKind) {
        sub = (sub ? sub + ' · ' : '') + '30秒試聴';
      }
      art = cur.artwork || '';
      bgmTrack = null;
    } else {
      bgmTrack = AUDIO_TRACKS[audio.trackIndex];
      elapsed = musicElapsed();
      if (audio.playing && elapsed >= bgmTrack.duration) {
        changeTrack(1, true);
        return;
      }
      if (elapsed > bgmTrack.duration) {
        elapsed = bgmTrack.duration;
      }
      duration = bgmTrack.duration;
      playing = audio.playing;
      title = bgmTrack.title;
      sub = bgmTrack.sub;
      art = '';
    }

    if (elapsed < 0) {
      elapsed = 0;
    }
    if (elapsed > duration) {
      elapsed = duration;
    }

    percent = Math.round((elapsed / duration) * 1000) / 10;
    if (percent < 0) {
      percent = 0;
    }
    if (percent > 100) {
      percent = 100;
    }

    setTextAll('.js-track-title', title);
    setTextAll('.js-track-sub', sub);
    setTextAll('.js-music-current', formatClockTime(elapsed));
    setTextAll('.js-music-duration', formatClockTime(duration));
    updateMusicArtwork(art);

    fills = queryAll('.js-music-fill');
    for (i = 0; i < fills.length; i++) {
      fills[i].style.width = percent + '%';
    }

    cards = queryAll('.js-music-card');
    for (i = 0; i < cards.length; i++) {
      if (playing) {
        addClass(cards[i], 'is-playing');
      } else {
        removeClass(cards[i], 'is-playing');
      }
    }

    playButtons = queryAll('.js-play');
    for (i = 0; i < playButtons.length; i++) {
      playButtons[i].setAttribute('aria-label', playing ? '一時停止' : '再生');
      playButtons[i].setAttribute('title', playing ? '一時停止' : '再生');
    }
  }

  function startMusic() {
    var track;
    var stepDuration;
    if (!ensureAudio()) {
      return false;
    }
    resumeAudio();
    track = AUDIO_TRACKS[audio.trackIndex];
    stepDuration = 60 / track.bpm / 2;
    audio.playing = true;
    audio.startedAt = audio.ctx.currentTime;
    audio.nextNoteTime = audio.ctx.currentTime + 0.08;
    audio.step = Math.floor(audio.elapsedBase / stepDuration);
    try {
      audio.master.gain.cancelScheduledValues(audio.ctx.currentTime);
      audio.master.gain.setValueAtTime(Math.max(audio.master.gain.value, 0.0001), audio.ctx.currentTime);
      audio.master.gain.linearRampToValueAtTime(0.95, audio.ctx.currentTime + 0.25);
    } catch (e) {
      /* ignore */
    }
    if (audio.timer) {
      clearInterval(audio.timer);
    }
    audio.timer = setInterval(scheduler, 80);
    scheduler();
    updateMusicUI();
    return true;
  }

  function pauseMusic() {
    var now;
    if (!audio.playing || !audio.ctx) {
      return;
    }
    audio.elapsedBase += audio.ctx.currentTime - audio.startedAt;
    audio.playing = false;
    if (audio.timer) {
      clearInterval(audio.timer);
      audio.timer = null;
    }
    try {
      now = audio.ctx.currentTime;
      audio.master.gain.cancelScheduledValues(now);
      audio.master.gain.setValueAtTime(Math.max(audio.master.gain.value, 0.0001), now);
      audio.master.gain.linearRampToValueAtTime(0.0001, now + 0.15);
    } catch (e) {
      /* ignore */
    }
    updateMusicUI();
  }

  function changeTrack(delta, keepPlaying) {
    var count = AUDIO_TRACKS.length;
    audio.trackIndex = (audio.trackIndex + delta + count) % count;
    audio.elapsedBase = 0;
    audio.step = 0;
    if (audio.ctx) {
      audio.startedAt = audio.ctx.currentTime;
      audio.nextNoteTime = audio.ctx.currentTime + 0.08;
    }
    if (!keepPlaying && audio.playing === false) {
      /* just refresh UI */
    }
    updateMusicUI();
  }

  function togglePlayMusic() {
    if (webAudio.mode === 'web' && webAudio.current && webAudio.el) {
      if (webAudio.el.paused) {
        safeAudioPlay(webAudio.el);
      } else {
        try { webAudio.el.pause(); } catch (e) {}
      }
      updateMusicUI();
      return;
    }
    if (audio.playing) {
      pauseMusic();
      return;
    }
    if (!startMusic()) {
      showResponse('この端末では音楽再生に対応していないみたい。', 'MUSIC');
    }
  }

  function playChime() {
    var now;
    var notes;
    var i;
    if (!ensureAudio()) {
      return;
    }
    resumeAudio();
    now = audio.ctx.currentTime + 0.04;
    notes = [76, 79, 84];
    if (!audio.playing && audio.master) {
      try {
        audio.master.gain.cancelScheduledValues(audio.ctx.currentTime);
        audio.master.gain.setValueAtTime(Math.max(audio.master.gain.value, 0.0001), audio.ctx.currentTime);
        audio.master.gain.linearRampToValueAtTime(0.95, audio.ctx.currentTime + 0.05);
      } catch (e) {
        /* ignore */
      }
    }
    for (i = 0; i < notes.length; i++) {
      playTone(notes[i], now + i * 0.16, 0.72, 'sine', 0.095, 0.02, 0.4, true);
    }
    if (!audio.playing) {
      setTimeout(function () {
        if (!audio.playing && audio.ctx && audio.master) {
          try {
            var t = audio.ctx.currentTime;
            audio.master.gain.cancelScheduledValues(t);
            audio.master.gain.setValueAtTime(Math.max(audio.master.gain.value, 0.0001), t);
            audio.master.gain.linearRampToValueAtTime(0.0001, t + 0.35);
          } catch (e) {
            /* ignore */
          }
        }
      }, 1100);
    }
  }

  /* ------------------------------------------------------------------------
     Status, waveform and buddy animation
     ------------------------------------------------------------------------ */

  var waveBars = [];
  var wavePhase = 0;

  function initWaveBars() {
    var holder = byId('wave-bars');
    var i;
    var bar;
    if (!holder) {
      return;
    }
    for (i = 0; i < 32; i++) {
      bar = document.createElement('span');
      bar.className = 'wave-bar';
      holder.appendChild(bar);
      waveBars.push(bar);
    }
    updateWaveBars();
    setInterval(updateWaveBars, 115);
  }

  function updateWaveBars() {
    var i;
    var height;
    var base;

    wavePhase += 0.36;
    for (i = 0; i < waveBars.length; i++) {
      if (state.listening) {
        base = Math.abs(Math.sin(wavePhase * 1.85 + i * 0.66));
        height = 5 + base * 23 * (0.62 + Math.random() * 0.38);
      } else if (state.speaking) {
        base = Math.abs(Math.sin(wavePhase * 1.35 + i * 0.8));
        height = 5 + base * 17 * (0.62 + Math.random() * 0.38);
      } else if (state.thinking) {
        base = Math.abs(Math.sin(wavePhase * 0.85 + i * 0.9));
        height = 4 + base * 10;
      } else {
        base = Math.abs(Math.sin(wavePhase * 0.36 + i * 0.55));
        height = 4 + base * 5.2;
      }
      if (height < 4) {
        height = 4;
      }
      if (height > 30) {
        height = 30;
      }
      waveBars[i].style.height = Math.round(height) + 'px';
    }
  }

  function updateStatus() {
    var app = byId('app');
    var pill = byId('wave-pill');
    var label = byId('wave-label');
    var buddyStatus = byId('buddy-status');
    var active = state.listening || state.thinking || state.speaking;
    var waveText;
    var buddyText;

    if (active) {
      addClass(pill, 'active');
      addClass(app, 'is-active');
    } else {
      removeClass(pill, 'active');
      removeClass(app, 'is-active');
    }

    if (state.listening) {
      waveText = '聞いています…';
      buddyText = 'きいてるよ…';
    } else if (state.thinking) {
      waveText = '考えています…';
      buddyText = 'かんがえてる…';
    } else if (state.speaking) {
      waveText = 'お話し中…';
      buddyText = 'おはなし中';
    } else if (state.happy) {
      waveText = state.theme === 'companion' ? 'タップして話しかけてね' : 'タップして話す';
      buddyText = 'えへへ';
    } else {
      waveText = state.theme === 'companion' ? 'タップして話しかけてね' : 'タップして話す';
      buddyText = 'タップして話しかけてね';
    }

    if (label) {
      label.textContent = waveText;
    }
    if (buddyStatus) {
      buddyStatus.textContent = buddyText;
    }
  }

  function pulseHappy(duration) {
    var app = byId('app');
    state.happy = true;
    addClass(app, 'is-happy');
    updateStatus();
    if (state.happyTimer) {
      clearTimeout(state.happyTimer);
    }
    state.happyTimer = setTimeout(function () {
      state.happy = false;
      removeClass(app, 'is-happy');
      updateStatus();
    }, duration || 1600);
  }

  function setThinking(on) {
    var app = byId('app');
    state.thinking = !!on;
    if (state.thinking) {
      addClass(app, 'is-thinking');
    } else {
      removeClass(app, 'is-thinking');
    }
    updateStatus();
  }

  /* ------------------------------------------------------------------------
     Speech synthesis
     ------------------------------------------------------------------------ */

  var voicesCache = [];

  function loadVoices() {
    if (!window.speechSynthesis || typeof window.speechSynthesis.getVoices !== 'function') {
      return;
    }
    try {
      voicesCache = window.speechSynthesis.getVoices() || [];
    } catch (e) {
      voicesCache = [];
    }
  }

  function pickJapaneseVoice() {
    var i;
    var voice;
    if (!voicesCache || !voicesCache.length) {
      loadVoices();
    }
    for (i = 0; i < voicesCache.length; i++) {
      voice = voicesCache[i];
      if (voice && voice.lang && (voice.lang.indexOf('ja') === 0 || voice.lang.indexOf('JA') === 0 || voice.lang === 'ja_JP')) {
        return voice;
      }
    }
    return null;
  }

  function finishSpeaking() {
    var app = byId('app');
    state.speaking = false;
    removeClass(app, 'is-speaking');
    updateStatus();
  }

  function speak(text, force) {
    var clean;
    var utterance;
    var voice;
    var finished;
    var fallbackMs;

    if (!text) {
      return;
    }
    if (!force && !state.tts) {
      return;
    }
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') {
      return;
    }

    clean = trim(String(text).replace(/\s+/g, ' '));
    if (!clean) {
      return;
    }

    try {
      window.speechSynthesis.cancel();
    } catch (e) {
      /* ignore */
    }

    try {
      utterance = new window.SpeechSynthesisUtterance(clean);
    } catch (e2) {
      return;
    }

    utterance.lang = 'ja-JP';
    utterance.rate = 1.0;
    utterance.pitch = state.theme === 'companion' ? 1.08 : 1.0;
    utterance.volume = 1;
    voice = pickJapaneseVoice();
    if (voice) {
      utterance.voice = voice;
    }

    finished = false;
    state.speaking = true;
    addClass(byId('app'), 'is-speaking');
    updateStatus();

    utterance.onstart = function () {
      state.speaking = true;
      addClass(byId('app'), 'is-speaking');
      updateStatus();
    };
    utterance.onend = function () {
      if (finished) {
        return;
      }
      finished = true;
      finishSpeaking();
    };
    utterance.onerror = function () {
      if (finished) {
        return;
      }
      finished = true;
      finishSpeaking();
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch (e3) {
      finishSpeaking();
      return;
    }

    if (state.speechTimer) {
      clearTimeout(state.speechTimer);
    }
    fallbackMs = Math.min(48000, 6000 + clean.length * 280);
    state.speechTimer = setTimeout(function () {
      if (state.speaking) {
        try {
          if (!window.speechSynthesis.speaking) {
            finishSpeaking();
          }
        } catch (e4) {
          finishSpeaking();
        }
      }
    }, fallbackMs);
  }

  /* ------------------------------------------------------------------------
     Response card
     ------------------------------------------------------------------------ */

  function hideResponse() {
    removeClass(byId('response-card'), 'visible');
    if (state.responseTimer) {
      clearTimeout(state.responseTimer);
      state.responseTimer = null;
    }
  }

  function showResponse(text, source) {
    var card = byId('response-card');
    var textEl = byId('response-text');
    var sourceEl = byId('response-source');
    var clean = trim(text);
    var hideAfter;

    if (!clean) {
      return;
    }
    if (textEl) {
      textEl.textContent = clean;
    }
    if (sourceEl) {
      sourceEl.textContent = source || 'CHAPPY';
    }
    addClass(card, 'visible');
    if (state.responseTimer) {
      clearTimeout(state.responseTimer);
    }
    hideAfter = Math.max(22000, Math.min(52000, clean.length * 260));
    state.responseTimer = setTimeout(hideResponse, hideAfter);
  }

  /* ------------------------------------------------------------------------
     Speech recognition & ask panel
     ------------------------------------------------------------------------ */

  function openAskPanel() {
    var panel = byId('ask-panel');
    var app = byId('app');
    removeClass(panel, 'hidden');
    addClass(app, 'is-asking');
  }

  function closeAskPanel() {
    var panel = byId('ask-panel');
    var app = byId('app');
    var input = byId('ask-input');
    addClass(panel, 'hidden');
    removeClass(app, 'is-asking');
    if (input) {
      input.blur();
    }
  }

  function setAskPlaceholder(text) {
    var input = byId('ask-input');
    if (input) {
      input.placeholder = text;
    }
  }

  function getSpeechRecognition() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function stopRecognition() {
    if (state.recognition && state.recognitionActive) {
      state.recognitionActive = false;
      try {
        state.recognition.stop();
      } catch (e) {
        try {
          state.recognition.abort();
        } catch (e2) {
          /* ignore */
        }
      }
    }
  }

  function bindRecognition(rec) {
    rec.onstart = function () {
      state.listening = true;
      updateStatus();
    };
    rec.onresult = function (event) {
      var finalText = '';
      var interim = '';
      var i;
      var result;
      var transcript;
      var input = byId('ask-input');
      var results = event && event.results ? event.results : [];

      for (i = event.resultIndex || 0; i < results.length; i++) {
        result = results[i];
        transcript = result && result[0] && result[0].transcript ? result[0].transcript : '';
        if (result && result.isFinal) {
          finalText += transcript;
        } else {
          interim += transcript;
        }
      }

      if (input && interim) {
        input.value = finalText + interim;
      }
      if (finalText) {
        if (input) {
          input.value = finalText;
        }
        state.listening = false;
        state.recognitionActive = false;
        try {
          rec.stop();
        } catch (e) {
          /* ignore */
        }
        updateStatus();
        submitQuestion(finalText);
      }
    };
    rec.onerror = function (event) {
      var err = event && event.error ? event.error : '';
      var input = byId('ask-input');
      state.listening = false;
      state.recognitionActive = false;
      updateStatus();
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        setAskPlaceholder('マイクが使えないみたい。ここに入力してね');
      } else if (err === 'no-speech') {
        setAskPlaceholder('聞こえなかったみたい。もう一度話すか入力してね');
      } else if (err !== 'aborted') {
        setAskPlaceholder('うまく聞き取れなかったよ。入力でもOK');
      }
      if (input) {
        try {
          input.focus();
        } catch (e) {
          /* ignore */
        }
      }
    };
    rec.onend = function () {
      state.recognitionActive = false;
      if (state.listening) {
        state.listening = false;
        updateStatus();
        setAskPlaceholder('ここに入力してもOKだよ');
      }
    };
  }

  function startListening() {
    var SR;
    var rec;
    var input;

    if (state.listening) {
      state.listening = false;
      stopRecognition();
      updateStatus();
      closeAskPanel();
      return;
    }

    openAskPanel();
    pulseHappy(1500);
    state.listening = true;
    updateStatus();
    setAskPlaceholder('話しかけてね（ここに入力してもOK）');
    input = byId('ask-input');
    SR = getSpeechRecognition();

    if (!SR) {
      state.listening = false;
      updateStatus();
      setAskPlaceholder('ここに質問を入力してね');
      if (input) {
        try {
          input.focus();
        } catch (e) {
          /* ignore */
        }
      }
      return;
    }

    try {
      if (!state.recognition) {
        state.recognition = new SR();
        state.recognition.lang = 'ja-JP';
        state.recognition.continuous = false;
        state.recognition.interimResults = true;
        state.recognition.maxAlternatives = 1;
        bindRecognition(state.recognition);
      }
      rec = state.recognition;
      rec.lang = 'ja-JP';
      state.recognitionActive = true;
      rec.start();
    } catch (e) {
      state.listening = false;
      state.recognitionActive = false;
      updateStatus();
      setAskPlaceholder('ここに質問を入力してね');
      if (input) {
        try {
          input.focus();
        } catch (e2) {
          /* ignore */
        }
      }
    }
  }

  function cancelAsk() {
    state.listening = false;
    stopRecognition();
    updateStatus();
    closeAskPanel();
  }

  function submitQuestion(rawText) {
    var text = trim(rawText);
    var input = byId('ask-input');
    if (!text) {
      return;
    }
    state.listening = false;
    stopRecognition();
    updateStatus();
    closeAskPanel();
    if (input) {
      input.value = '';
    }
    askAI(text);
  }

  /* ------------------------------------------------------------------------
     Local command parser & chat
     ------------------------------------------------------------------------ */

  function parseNumberToken(token) {
    var parts;
    var tens;
    var ones;
    var value;
    var i;
    var ch;
    if (!token) {
      return null;
    }
    if (/^[0-9]+$/.test(token)) {
      return parseInt(token, 10);
    }
    if (token === '百') {
      return 100;
    }
    if (token.indexOf('十') !== -1) {
      parts = token.split('十');
      if (parts.length === 2) {
        if (parts[0] === '') {
          tens = 1;
        } else if (parts[0].length === 1 && '一二三四五六七八九'.indexOf(parts[0]) !== -1) {
          tens = '一二三四五六七八九'.indexOf(parts[0]) + 1;
        } else {
          tens = 0;
        }
        if (parts[1] === '') {
          ones = 0;
        } else if (parts[1].length === 1 && '一二三四五六七八九'.indexOf(parts[1]) !== -1) {
          ones = '一二三四五六七八九'.indexOf(parts[1]) + 1;
        } else {
          ones = 0;
        }
        return tens * 10 + ones;
      }
    }
    value = 0;
    for (i = 0; i < token.length; i++) {
      ch = token.charAt(i);
      if ('一二三四五六七八九'.indexOf(ch) !== -1) {
        value = value * 10 + ('一二三四五六七八九'.indexOf(ch) + 1);
      } else if (ch === '零' || ch === '〇') {
        value = value * 10;
      } else {
        return null;
      }
    }
    return value;
  }

  function extractDuration(text) {
    var numPattern = '([0-9]+|[一二三四五六七八九十]+)';
    var patterns = [
      new RegExp(numPattern + '\\s*(秒|分|時間)\\s*(?:の)?\\s*(?:タイマー|後|後で|計って|はかって|セット)'),
      new RegExp('タイマー\\s*(?:を)?\\s*' + numPattern + '\\s*(秒|分|時間)'),
      new RegExp('あと\\s*' + numPattern + '\\s*(秒|分|時間)')
    ];
    var i;
    var match;
    var value;
    var unit;
    var ms;
    var label;

    for (i = 0; i < patterns.length; i++) {
      match = text.match(patterns[i]);
      if (match) {
        value = parseNumberToken(match[1]);
        unit = match[2];
        if (value === null || value <= 0) {
          return null;
        }
        if (unit === '秒') {
          ms = value * 1000;
          label = value + '秒';
        } else if (unit === '分') {
          ms = value * 60 * 1000;
          label = value + '分';
        } else {
          ms = value * 60 * 60 * 1000;
          label = value + '時間';
        }
        return { ms: ms, label: label };
      }
    }
    return null;
  }

  function formatCountdown(ms) {
    var total = Math.ceil(ms / 1000);
    var h;
    var m;
    var s;
    if (total < 0) {
      total = 0;
    }
    h = Math.floor(total / 3600);
    m = Math.floor((total % 3600) / 60);
    s = total % 60;
    if (h > 0) {
      return h + ':' + pad2(m) + ':' + pad2(s);
    }
    return pad2(m) + ':' + pad2(s);
  }

  function updateTimerChip() {
    var chip = byId('timer-chip');
    if (!chip) {
      return;
    }
    if (!state.timerEndAt) {
      addClass(chip, 'hidden');
      return;
    }
    removeClass(chip, 'hidden');
    chip.textContent = 'タイマー ' + formatCountdown(state.timerEndAt - Date.now());
  }

  function stopTimer(silent) {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
    state.timerEndAt = 0;
    updateTimerChip();
    if (!silent) {
      /* caller handles reply */
    }
  }

  function tickTimer() {
    var left;
    if (!state.timerEndAt) {
      return;
    }
    left = state.timerEndAt - Date.now();
    if (left <= 0) {
      stopTimer(true);
      showResponse('タイマーが終わったよ！おつかれさま。', 'TIMER');
      speak('タイマーが終わったよ！');
      pulseHappy(2400);
      playChime();
      return;
    }
    updateTimerChip();
  }

  function startTimer(duration) {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
    state.timerEndAt = Date.now() + duration.ms;
    updateTimerChip();
    state.timerInterval = setInterval(tickTimer, 500);
  }

  function currentTrack() {
    return AUDIO_TRACKS[audio.trackIndex];
  }

  function handleLocalCommand(rawText) {
    var text = normalizeText(rawText);
    var lower = text.toLowerCase();
    var app = byId('app');
    var duration;
    var themeTarget;
    var musicReq;
    var remaining;

    /* Timer cancel / remaining */
    if (text.indexOf('タイマー') !== -1 && containsAny(text, ['止め', 'とめて', '停止', 'キャンセル', '取り消', '取りけ', '消して', 'やめ', 'ストップ'])) {
      if (state.timerEndAt) {
        stopTimer(true);
        return { reply: 'タイマーを止めたよ。' };
      }
      return { reply: 'タイマーは動いていないよ。' };
    }

    if (text.indexOf('タイマー') !== -1 && containsAny(text, ['残り', 'あとどれ', 'あと何分', 'あと何秒', 'どのくらい'])) {
      if (state.timerEndAt) {
        remaining = state.timerEndAt - Date.now();
        if (remaining < 0) {
          remaining = 0;
        }
        return { reply: 'タイマーはあと ' + formatCountdown(remaining) + ' だよ。' };
      }
      return { reply: 'タイマーは動いていないよ。' };
    }

    /* Timer set */
    if (text.indexOf('タイマー') !== -1 || containsAny(text, ['計って', 'はかって', 'あと', '後で', '後に'])) {
      duration = extractDuration(text);
      if (duration) {
        if (duration.ms > 6 * 60 * 60 * 1000) {
          return { reply: 'タイマーは6時間以内でお願いね。' };
        }
        startTimer(duration);
        return { reply: duration.label + 'のタイマーをセットしたよ。おわったら教えるね。' };
      }
    }

    /* Music */
    musicReq = extractMusicQuery(text);
    if (musicReq && musicReq.blocked) {
      musicReq = null;
    }
    if (containsAny(lower, ['音楽', 'ミュージック', 'bgm', '曲', 'lo-fi', 'lofi', 'ローファイ']) || musicReq) {
      if (containsAny(text, ['何の曲', '曲名', '今の曲', 'なんの曲', 'なにの曲'])) {
        return { reply: '今は「' + currentMediaTitle() + '」を' + (isMusicPlaying() ? '再生中だよ。' : '選んでいるよ。') };
      }
      if (containsAny(text, ['止め', 'とめて', '停止', 'ストップ', '消して', 'off'])) {
        if (stopAnyMusic()) {
          return { reply: '音楽を止めたよ。' };
        }
        return { reply: '音楽は止まっているよ。' };
      }
      if (containsAny(text, ['次の曲', 'つぎの曲', '次へ', 'スキップ', '次の'])) {
        skipMusic(1);
        return { reply: '次の曲「' + currentMediaTitle() + '」にしたよ。' };
      }
      if (containsAny(text, ['前の曲', 'まえの曲', '戻して', 'バック'])) {
        skipMusic(-1);
        return { reply: '前の曲「' + currentMediaTitle() + '」にしたよ。' };
      }
      if (musicReq && musicReq.query && !musicReq.generic) {
        startSongSearch(musicReq.query);
        return { reply: '「' + musicReq.query + '」で探すね。', source: 'MUSIC' };
      }
      if (containsAny(lower, ['作業用', 'lo-fi', 'lofi', 'ローファイ']) || (musicReq && musicReq.generic)) {
        if (webAudio.mode === 'web' || !audio.playing) {
          if (!playBgmIndex(audio.trackIndex)) {
            return { reply: 'この端末では音楽再生に対応していないみたい。' };
          }
          return { reply: '作業用BGM「' + currentTrack().title + '」を流すね。' };
        }
        return { reply: 'もう作業用BGM「' + currentTrack().title + '」が流れているよ。' };
      }
      if (containsAny(text, ['かけて', 'つけて', '流して', '再生', 'スタート', 'play', 'ならして', '鳴らして'])) {
        if (webAudio.mode === 'web') {
          if (!playBgmIndex(audio.trackIndex)) {
            return { reply: 'この端末では音楽再生に対応していないみたい。' };
          }
          return { reply: '作業用BGM「' + currentTrack().title + '」に切り替えたよ。' };
        }
        if (audio.playing) {
          return { reply: 'もう流れているよ。「' + currentTrack().title + '」だよ。' };
        }
        if (!startMusic()) {
          return { reply: 'この端末では音楽再生に対応していないみたい。' };
        }
        return { reply: '「' + currentTrack().title + '」を流すね。' };
      }
      if (text === '音楽' || text === 'ミュージック') {
        return { reply: '音楽を流すときは「音楽かけて」って言ってね。「STUTSかけて」みたいにアーティスト名も探せるよ。' };
      }
    }

    /* Weather */
    if (containsAny(text, ['天気', '気温', '降水', '雨', '雪', '暑い', '寒い', '何度'])) {
      return { reply: weatherReply(), source: 'WEATHER' };
    }

    /* Time & date */
    if (containsAny(text, ['今何時', '何時', '時間', '時刻'])) {
      var now = new Date();
      return { reply: '今は ' + now.getHours() + '時' + pad2(now.getMinutes()) + '分 だよ。' };
    }
    if (containsAny(text, ['何日', '日付', '今日は何', '曜日', '何曜'])) {
      var today = new Date();
      return { reply: '今日は' + (today.getMonth() + 1) + '月' + today.getDate() + '日、' + WEEKDAYS[today.getDay()] + 'だよ。' };
    }

    /* Theme */
    themeTarget = null;
    if (containsAny(text, ['相棒', 'かわいく', '可愛く', 'かわいいモード', 'キャラクター'])) {
      if (text === '相棒' || containsAny(text, ['して', 'に', 'へ', 'モード', 'テーマ', '変え', '切替', 'きりかえ'])) {
        themeTarget = 'companion';
      }
    } else if (containsAny(text, ['インテリア', 'おしゃれ', 'スタンバイ']) && containsAny(text, ['して', 'に', 'へ', 'モード', 'テーマ', '変え', '切替', 'きりかえ'])) {
      themeTarget = 'interior';
    }
    if (themeTarget) {
      applyTheme(themeTarget, true);
      if (themeTarget === 'companion') {
        return { reply: 'かわいい相棒版に切り替えたよ。よろしくね。' };
      }
      return { reply: 'おしゃれインテリア版に切り替えたよ。静かな夜を楽しんでね。' };
    }

    /* Night dim */
    if (containsAny(text, ['暗くして', '夜間', '減光', 'くらいにして', '暗めにして'])) {
      applyDim(true, true);
      return { reply: '画面をすこし暗くしたよ。' };
    }
    if (containsAny(text, ['明るくして', '通常の明るさ', '昼間', '減光やめて', '減光解除'])) {
      applyDim(false, true);
      return { reply: '画面を明るく戻したよ。' };
    }

    /* Fullscreen */
    if (containsAny(text, ['全画面', 'フルスクリーン', 'フル画面'])) {
      if (containsAny(text, ['やめ', '解除', '戻', 'オフ', 'off'])) {
        exitFullscreen();
        return { reply: '全画面を解除したよ。' };
      }
      requestFullscreen();
      return { reply: '全画面に切り替えたよ。' };
    }

    /* Settings */
    if (text.indexOf('設定') !== -1) {
      openSettings();
      return { reply: '設定を開いたよ。' };
    }

    /* Greetings & light chat */
    if (text.indexOf('おはよう') !== -1) {
      return { reply: 'おはよう！今日もいい一日にしようね。' };
    }
    if (text.indexOf('こんにちは') !== -1) {
      return { reply: 'こんにちは。何かあったら気軽に話しかけてね。' };
    }
    if (text.indexOf('こんばんは') !== -1) {
      return { reply: 'こんばんは。今日もおつかれさま。' };
    }
    if (containsAny(text, ['ありがと', 'サンキュー', 'thank'])) {
      return { reply: 'どういたしまして。いつでも話しかけてね。' };
    }
    if (containsAny(text, ['かわいい', '可愛い', 'すごい', 'えらい', 'すき', '好き', '偉い'])) {
      return { reply: 'えへへ、ありがとう。うれしいな。' };
    }
    if (containsAny(text, ['疲れ', 'つかれ', 'しんどい', 'だるい'])) {
      return { reply: 'おつかれさま。少しひと息ついて、温かい飲み物でもどう？' };
    }
    if (containsAny(text, ['眠い', 'ねむい', '寝る', 'ねる', 'おやすみ'])) {
      return { reply: '今日もおつかれさま。無理しすぎず、ゆっくり休んでね。' };
    }
    if (containsAny(text, ['お腹すいた', 'おなかすいた', '腹減った', 'はらへった'])) {
      return { reply: '何か食べたくなっちゃうね。温かいものがおすすめだよ。' };
    }
    if (containsAny(text, ['暇', 'ひま', 'つまらない', '退屈'])) {
      return { reply: '音楽でも流そうか？「音楽かけて」って言ってみて。' };
    }
    if (containsAny(text, ['元気', '調子', 'どうしてる', 'げんき'])) {
      return { reply: '元気だよ！きみはどう？' };
    }
    if (containsAny(text, ['名前', '誰', 'だれ', '自己紹介', 'あなたは'])) {
      return { reply: '卓上AIアシスタントのチャッピーだよ。時計や天気、音楽、タイマー、おしゃべりができるよ。' };
    }
    if (containsAny(text, ['できること', '何ができる', 'なにができる', '使い方'])) {
      return { reply: '「今何時」「天気は」「3分タイマー」「音楽かけて」「かわいくして」って話しかけられるよ。設定からGeminiのキーを入れると、もっと自由におしゃべりできるようになるんだ。' };
    }
    if (containsAny(text, ['いってきます', '行ってきます'])) {
      return { reply: 'いってらっしゃい！気をつけてね。' };
    }
    if (containsAny(text, ['ただいま', '帰った', '帰宅'])) {
      return { reply: 'おかえりなさい。おつかれさま。' };
    }
    if (containsAny(text, ['頑張', 'がんば', '応援'])) {
      return { reply: '応援してるよ。ひとつずつで大丈夫。' };
    }
    if (containsAny(text, ['歌って', '歌える'])) {
      return { reply: '歌は苦手だけど、音楽なら流せるよ。「音楽かけて」って言ってみて。' };
    }
    if (text === 'ねえ' || text === 'もしもし' || text === 'やっほー' || text === 'やあ') {
      return { reply: 'はーい、なに？' };
    }

    return null;
  }

  function localFallbackReply() {
    return 'うーん、それはまだ勉強中かも。今は「今何時」「天気は」「3分タイマー」「音楽かけて」「かわいくして」みたいに話しかけられるよ。設定からGeminiのキーを入れると、もっと自由におしゃべりできるようになるんだ。';
  }

  /* ------------------------------------------------------------------------
     Gemini API (key is stored only in localStorage)
     ------------------------------------------------------------------------ */

  function buildGeminiPrompt(question) {
    var now = new Date();
    var context = '現在時刻は ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes()) + '、今日は' + (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + WEEKDAYS[now.getDay()] + 'です。';
    if (state.weather) {
      context += '茅ヶ崎市の天気は ' + describeWeather(state.weather.code) + '、気温 ' + formatTemp(state.weather.temp) + '℃、最高 ' + formatInt(state.weather.high) + '℃、最低 ' + formatInt(state.weather.low) + '℃、降水確率 ' + formatInt(state.weather.rain) + '% です。';
    }
    return 'あなたは卓上AIディスプレイのやさしい音声アシスタント「チャッピー」です。日本語で、自然に話しかけるように短く1〜2文で答えてください。絵文字やMarkdownは使わないでください。' + context + 'ユーザーの質問：' + question;
  }

  function requestGemini(model, key, prompt, callback) {
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
    var payload = {
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }]
        }
      ],
      generationConfig: {
        temperature: 0.8,
        maxOutputTokens: 220
      }
    };
    var xhr;
    var finished = false;

    function done(err, text, status) {
      if (finished) {
        return;
      }
      finished = true;
      callback(err, text, status);
    }

    try {
      xhr = new XMLHttpRequest();
    } catch (e) {
      done({ message: 'xhr', status: 0 }, null, 0);
      return;
    }

    xhr.open('POST', url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    try {
      xhr.timeout = 22000;
    } catch (e1) {
      /* ignore */
    }

    xhr.onreadystatechange = function () {
      var data;
      var candidate;
      var parts;
      var i;
      var out;
      if (xhr.readyState !== 4) {
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          data = JSON.parse(xhr.responseText);
        } catch (e2) {
          done({ message: 'parse', status: xhr.status }, null, xhr.status);
          return;
        }
        candidate = data && data.candidates && data.candidates[0] ? data.candidates[0] : null;
        if (!candidate || !candidate.content || !candidate.content.parts) {
          done({ message: 'empty', status: xhr.status }, null, xhr.status);
          return;
        }
        parts = candidate.content.parts;
        out = '';
        for (i = 0; i < parts.length; i++) {
          if (parts[i] && parts[i].text) {
            out += parts[i].text;
          }
        }
        out = trim(out.replace(/[*\x60#]/g, '').replace(/\n+/g, ' '));
        if (!out) {
          done({ message: 'empty', status: xhr.status }, null, xhr.status);
          return;
        }
        done(null, out, xhr.status);
      } else {
        done({ message: 'http', status: xhr.status }, null, xhr.status);
      }
    };
    xhr.onerror = function () {
      done({ message: 'network', status: 0 }, null, 0);
    };
    xhr.ontimeout = function () {
      done({ message: 'timeout', status: 0 }, null, 0);
    };

    try {
      xhr.send(JSON.stringify(payload));
    } catch (e3) {
      done({ message: 'send', status: 0 }, null, 0);
    }
  }

  function callGemini(question, callback) {
    var key = state.geminiKey;
    var model = state.geminiModel || 'gemini-2.5-flash';
    var prompt;

    if (!key) {
      callback({ message: 'no-key', status: 0 }, null);
      return;
    }
    prompt = buildGeminiPrompt(question);
    requestGemini(model, key, prompt, function (err, text, status) {
      if (err && status === 404 && model !== 'gemini-2.0-flash') {
        requestGemini('gemini-2.0-flash', key, prompt, function (err2, text2, status2) {
          callback(err2, text2, status2);
        });
        return;
      }
      callback(err, text, status);
    });
  }

  function callFreeAI(question, callback) {
    var xhr;
    var finished = false;

    function done(err, reply, status) {
      if (finished) {
        return;
      }
      finished = true;
      callback(err, reply, status);
    }

    if (!FREE_AI_URL) {
      done({ message: 'no-endpoint', status: 0 }, null, 0);
      return;
    }
    try {
      xhr = new XMLHttpRequest();
      xhr.open('POST', FREE_AI_URL, true);
      xhr.setRequestHeader('Content-Type', 'application/json');
    } catch (e) {
      done({ message: 'open', status: 0 }, null, 0);
      return;
    }
    try { xhr.timeout = 45000; } catch (e1) {}
    xhr.onreadystatechange = function () {
      var data;
      var reply;
      if (xhr.readyState !== 4) {
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        data = null;
        try { data = JSON.parse(xhr.responseText); } catch (e2) { data = null; }
        reply = '';
        if (data) {
          if (typeof data.reply === 'string') {
            reply = data.reply;
          } else if (typeof data.text === 'string') {
            reply = data.text;
          } else if (typeof data.response === 'string') {
            reply = data.response;
          } else if (data.assistantMessage && typeof data.assistantMessage.content === 'string') {
            reply = data.assistantMessage.content;
          }
        }
        if (reply) {
          done(null, trim(reply), xhr.status);
        } else {
          done({ message: 'empty', status: xhr.status }, null, xhr.status);
        }
      } else {
        done({ message: 'http', status: xhr.status }, null, xhr.status);
      }
    };
    xhr.onerror = function () { done({ message: 'network', status: 0 }, null, 0); };
    xhr.ontimeout = function () { done({ message: 'timeout', status: 0 }, null, 0); };
    try {
      xhr.send(JSON.stringify({ prompt: buildGeminiPrompt(question), message: question }));
    } catch (e3) {
      done({ message: 'send', status: 0 }, null, 0);
    }
  }

  function geminiErrorMessage(err) {
    var status = err && err.status ? err.status : 0;
    if (err && err.message === 'timeout') {
      return 'お返事がタイムアウトしちゃった。ネット接続を確認して、もう一度話しかけてね。';
    }
    if (status === 400 || status === 401 || status === 403) {
      return 'APIキーが正しくないか、使えないみたい。設定を確認してね。';
    }
    if (status === 429) {
      return 'いまちょっと混み合っているみたい。少し待ってから、もう一度話しかけてね。';
    }
    return 'うまく答えを持ってこられなかったみたい。ネット接続か、設定のAPIキーを確認してね。';
  }

  function askAI(rawText) {
    var question = trim(rawText);
    var local;

    if (!question) {
      return;
    }

    local = handleLocalCommand(question);
    if (local) {
      showResponse(local.reply, local.source || 'LOCAL');
      speak(local.reply);
      pulseHappy(1600);
      return;
    }

    if (state.geminiKey) {
      setThinking(true);
      callGemini(question, function (err, reply) {
        var message;
        setThinking(false);
        if (err || !reply) {
          message = geminiErrorMessage(err);
          showResponse(message, 'GEMINI');
          speak(message);
          return;
        }
        showResponse(reply, 'GEMINI');
        speak(reply);
        pulseHappy(1600);
      });
      return;
    }

    if (FREE_AI_URL) {
      setThinking(true);
      callFreeAI(question, function (err, reply) {
        var message;
        setThinking(false);
        if (err || !reply) {
          message = geminiErrorMessage(err);
          showResponse(message, 'GEMINI');
          speak(message);
          return;
        }
        showResponse(reply, 'GEMINI');
        speak(reply);
        pulseHappy(1600);
      });
      return;
    }

    showResponse(localFallbackReply(), 'LOCAL');
    speak(localFallbackReply());
    pulseHappy(1400);
  }

  /* ------------------------------------------------------------------------
     Theme, dim, fullscreen, settings
     ------------------------------------------------------------------------ */

  function applyTheme(theme, notify) {
    var app = byId('app');
    var meta = byId('theme-color-meta');
    var buttons;
    var i;
    var button;
    var active;

    state.theme = theme === 'companion' ? 'companion' : 'interior';
    removeClass(app, 'theme-interior');
    removeClass(app, 'theme-companion');
    addClass(app, 'theme-' + state.theme);

    buttons = queryAll('.theme-option');
    for (i = 0; i < buttons.length; i++) {
      button = buttons[i];
      active = button.getAttribute('data-theme') === state.theme;
      if (active) {
        addClass(button, 'active');
      } else {
        removeClass(button, 'active');
      }
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    if (meta) {
      meta.setAttribute('content', state.theme === 'companion' ? '#140f18' : '#090b10');
    }
    storageSet(STORAGE_KEYS.theme, state.theme);
    updateStatus();
    if (notify) {
      pulseHappy(900);
    }
  }

  function applyDim(on, save) {
    var dimBtn = byId('dim-btn');
    state.dim = !!on;
    if (state.dim) {
      addClass(document.body, 'is-dimmed');
      addClass(dimBtn, 'on');
    } else {
      removeClass(document.body, 'is-dimmed');
      removeClass(dimBtn, 'on');
    }
    if (dimBtn) {
      dimBtn.setAttribute('aria-pressed', state.dim ? 'true' : 'false');
      dimBtn.setAttribute('aria-label', state.dim ? '夜間減光を解除' : '夜間減光');
      dimBtn.setAttribute('title', state.dim ? '夜間減光を解除' : '夜間減光');
    }
    if (save) {
      storageSet(STORAGE_KEYS.dim, state.dim ? '1' : '0');
    }
  }

  function isFullscreen() {
    return document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || null;
  }

  function requestFullscreen() {
    var el = document.documentElement;
    var fn = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen || el.mozRequestFullScreen;
    var result;
    if (!fn) {
      return;
    }
    try {
      result = fn.call(el);
      if (result && typeof result.catch === 'function') {
        result.catch(function () {});
      }
    } catch (e) {
      /* ignore */
    }
  }

  function exitFullscreen() {
    var fn = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen || document.mozCancelFullScreen;
    var result;
    if (!fn) {
      return;
    }
    try {
      result = fn.call(document);
      if (result && typeof result.catch === 'function') {
        result.catch(function () {});
      }
    } catch (e) {
      /* ignore */
    }
  }

  function updateFullscreenUI() {
    var btn = byId('fullscreen-btn');
    var active = !!isFullscreen();
    if (!btn) {
      return;
    }
    if (active) {
      addClass(btn, 'on');
    } else {
      removeClass(btn, 'on');
    }
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.setAttribute('aria-label', active ? '全画面を解除' : '全画面表示');
    btn.setAttribute('title', active ? '全画面を解除' : '全画面表示');
  }

  function toggleFullscreen() {
    if (isFullscreen()) {
      exitFullscreen();
    } else {
      requestFullscreen();
    }
  }

  function openSettings() {
    var modal = byId('settings-modal');
    var keyInput = byId('gemini-key');
    var modelInput = byId('gemini-model');
    var ttsToggle = byId('tts-toggle');
    var note = byId('settings-note');
    var keyToggle;

    if (keyInput) {
      keyInput.value = state.geminiKey;
      keyInput.type = 'password';
    }
    keyToggle = byId('key-toggle');
    if (keyToggle) {
      keyToggle.textContent = '表示';
    }
    if (modelInput) {
      modelInput.value = state.geminiModel;
    }
    if (ttsToggle) {
      ttsToggle.checked = state.tts;
    }
    if (note) {
      note.textContent = '';
      removeClass(note, 'error');
    }
    addClass(modal, 'open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeSettings() {
    var modal = byId('settings-modal');
    var keyInput = byId('gemini-key');
    if (keyInput) {
      keyInput.value = '';
    }
    removeClass(modal, 'open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function setSettingsNote(text, isError) {
    var note = byId('settings-note');
    if (!note) {
      return;
    }
    note.textContent = text;
    if (isError) {
      addClass(note, 'error');
    } else {
      removeClass(note, 'error');
    }
  }

  function saveSettings() {
    var keyInput = byId('gemini-key');
    var modelInput = byId('gemini-model');
    var ttsToggle = byId('tts-toggle');
    var newKey = keyInput ? trim(keyInput.value) : '';
    var newModel = modelInput ? trim(modelInput.value) : '';

    if (!newModel) {
      newModel = 'gemini-2.5-flash';
    }

    state.geminiKey = newKey;
    state.geminiModel = newModel;
    state.tts = ttsToggle ? !!ttsToggle.checked : true;

    if (newKey) {
      storageSet(STORAGE_KEYS.geminiKey, newKey);
    } else {
      storageRemove(STORAGE_KEYS.geminiKey);
    }
    storageSet(STORAGE_KEYS.geminiModel, newModel);
    storageSet(STORAGE_KEYS.tts, state.tts ? '1' : '0');

    setSettingsNote('保存しました', false);
    setTimeout(closeSettings, 360);
  }

  function clearGeminiKey() {
    var keyInput = byId('gemini-key');
    state.geminiKey = '';
    storageRemove(STORAGE_KEYS.geminiKey);
    if (keyInput) {
      keyInput.value = '';
    }
    setSettingsNote('キーを消しました', false);
  }

  function toggleKeyVisibility() {
    var keyInput = byId('gemini-key');
    var btn = byId('key-toggle');
    if (!keyInput || !btn) {
      return;
    }
    if (keyInput.type === 'password') {
      keyInput.type = 'text';
      btn.textContent = '隠す';
    } else {
      keyInput.type = 'password';
      btn.textContent = '表示';
    }
  }

  var audioUnlocked = false;

  function unlockAudioOnce() {
    if (audioUnlocked) {
      return;
    }
    audioUnlocked = true;
    if (ensureAudio()) {
      resumeAudio();
    }
  }

  /* ------------------------------------------------------------------------
     Event binding
     ------------------------------------------------------------------------ */

  function bindEvents() {
    var themeButtons = queryAll('.theme-option');
    var playButtons = queryAll('.js-play');
    var prevButtons = queryAll('.js-prev');
    var nextButtons = queryAll('.js-next');
    var wavePill = byId('wave-pill');
    var askInput = byId('ask-input');
    var buddy = byId('buddy');
    var modal = byId('settings-modal');
    var i;

    for (i = 0; i < themeButtons.length; i++) {
      (function (btn) {
        on(btn, 'click', function () {
          applyTheme(btn.getAttribute('data-theme'), true);
        });
      })(themeButtons[i]);
    }

    for (i = 0; i < playButtons.length; i++) {
      on(playButtons[i], 'click', togglePlayMusic);
    }
    for (i = 0; i < prevButtons.length; i++) {
      on(prevButtons[i], 'click', function () {
        skipMusic(-1);
      });
    }
    for (i = 0; i < nextButtons.length; i++) {
      on(nextButtons[i], 'click', function () {
        skipMusic(1);
      });
    }

    var musicSearchButtons = queryAll('.js-music-search');
    for (i = 0; i < musicSearchButtons.length; i++) {
      on(musicSearchButtons[i], 'click', openMusicModal);
    }
    on(byId('music-close'), 'click', closeMusicModal);
    on(byId('music-backdrop'), 'click', closeMusicModal);
    on(byId('music-search-btn'), 'click', runMusicModalSearch);
    on(byId('music-search-input'), 'keydown', function (event) {
      var key = event.key || '';
      var code = event.keyCode || event.which;
      if (key === 'Enter' || code === 13) {
        if (event.preventDefault) {
          event.preventDefault();
        }
        runMusicModalSearch();
      }
    });

    var musicVolumeInputs = queryAll('.js-music-volume');
    for (i = 0; i < musicVolumeInputs.length; i++) {
      on(musicVolumeInputs[i], 'input', function () {
        var v = Number(this.value);
        if (isNaN(v)) { v = 80; }
        state.volume = Math.max(0, Math.min(1, v / 100));
        applyVolume(true);
      });
    }

    on(byId('settings-btn'), 'click', openSettings);
    on(byId('settings-close'), 'click', closeSettings);
    on(byId('settings-backdrop'), 'click', closeSettings);
    on(byId('settings-save'), 'click', saveSettings);
    on(byId('key-clear'), 'click', clearGeminiKey);
    on(byId('key-toggle'), 'click', toggleKeyVisibility);
    on(byId('voice-test'), 'click', function () {
      if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') {
        setSettingsNote('この端末では読み上げに対応していないみたい', true);
        return;
      }
      setSettingsNote('読み上げをテストします', false);
      speak('こんにちは。チャッピーだよ。よろしくね。', true);
    });

    on(byId('fullscreen-btn'), 'click', toggleFullscreen);
    on(byId('dim-btn'), 'click', function () {
      applyDim(!state.dim, true);
    });
    on(byId('response-close'), 'click', hideResponse);

    on(wavePill, 'click', startListening);
    on(byId('ask-send'), 'click', function () {
      submitQuestion(byId('ask-input').value);
    });
    on(byId('ask-cancel'), 'click', cancelAsk);
    on(askInput, 'keydown', function (event) {
      var key = event.key || '';
      var code = event.keyCode || event.which;
      if (key === 'Enter' || code === 13) {
        if (event.preventDefault) {
          event.preventDefault();
        }
        submitQuestion(askInput.value);
      }
    });

    on(buddy, 'click', startListening);
    on(buddy, 'keydown', function (event) {
      var key = event.key || '';
      var code = event.keyCode || event.which;
      if (key === 'Enter' || key === ' ' || key === 'Spacebar' || code === 13 || code === 32) {
        if (event.preventDefault) {
          event.preventDefault();
        }
        startListening();
      }
    });

    on(document, 'click', unlockAudioOnce);
    on(document, 'touchstart', unlockAudioOnce);

    on(document, 'fullscreenchange', updateFullscreenUI);
    on(document, 'webkitfullscreenchange', updateFullscreenUI);
    on(document, 'mozfullscreenchange', updateFullscreenUI);

    on(document, 'keydown', function (event) {
      var key = event.key || '';
      var code = event.keyCode || event.which;
      if (key === 'Escape' || key === 'Esc' || code === 27) {
        var musicModal = byId('music-modal');
        if (modal && hasClass(modal, 'open')) {
          closeSettings();
        } else if (musicModal && hasClass(musicModal, 'open')) {
          closeMusicModal();
        } else if (byId('ask-panel') && !hasClass(byId('ask-panel'), 'hidden')) {
          cancelAsk();
        } else {
          hideResponse();
        }
      }
    });

    on(document, 'visibilitychange', function () {
      if (!document.hidden) {
        updateClock();
        updateTimerChip();
      }
    });
  }

  function init() {
    loadState();
    applyTheme(state.theme, false);
    applyDim(state.dim, false);
    updateClock();
    setInterval(updateClock, 250);
    initWaveBars();
    loadWeatherCache();
    fetchWeather();
    setInterval(fetchWeather, 30 * 60 * 1000);
    updateMusicUI();
    setInterval(updateMusicUI, 400);
    renderBgmList();
    updateVolumeUI();
    warmServers();
    setInterval(warmServers, 9 * 60 * 1000);
    bindEvents();
    loadVoices();
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.onvoiceschanged = loadVoices;
      } catch (e) {
        /* ignore */
      }
      setTimeout(loadVoices, 800);
    }
    updateFullscreenUI();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, false);
  } else {
    init();
  }
})();
