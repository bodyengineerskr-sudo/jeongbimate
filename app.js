/*!
 * 정비메이트(JeongbiMate) — app.js (v1.2)
 * · 사전 견적 요청서·입점 신청 제출 시 localStorage(evd_leads · evd_partner_draft)에 먼저 백업한 뒤
 *   Supabase REST(car_leads · car_shops)로 POST · 실패 시에만 "이 브라우저에만 임시 저장"으로 정직하게 안내
 * · 체크리스트(evd_ev_check)·테마(evd_theme)는 지금도 브라우저에만 저장
 * · GA4는 gtag.js + 측정 ID(CFG.GA4_MEASUREMENT_ID)만 사용 · PII는 이벤트 파라미터로 보내지 않음
 * · 페이지 구분: body[data-page] = home | ev-check | quote-guide | partners | legal | 404
 */
(function () {
  "use strict";

  var CFG = window.JEONGBIMATE_CONFIG || {};
  var SB_URL = String(CFG.SUPABASE_URL || "").replace(/\/+$/, "");
  var SB_KEY = CFG.SUPABASE_ANON_KEY || "";
  var GA4_ID = CFG.GA4_MEASUREMENT_ID || "";
  var MSG_OK = "접수 완료 · 서버에 안전하게 저장되었습니다";
  var MSG_LOCAL = "임시 저장됨 · 서버 전송에 실패해 이 브라우저에만 저장되었습니다 (다시 시도 가능)";
  var LS_THEME = "evd_theme";
  var LS_LEADS = "evd_leads";
  var LS_CHECK = "evd_ev_check";
  var LS_DRAFT = "evd_partner_draft";
  var MAX_LEADS = 20;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function stamp(d) {
    var x = d || new Date();
    return x.getFullYear() + "-" + pad2(x.getMonth() + 1) + "-" + pad2(x.getDate()) +
      " " + pad2(x.getHours()) + ":" + pad2(x.getMinutes());
  }
  function lsGetJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null || raw === "") return fallback;
      var val = JSON.parse(raw);
      return val == null ? fallback : val;
    } catch (e) { return fallback; }
  }
  function lsSetJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }
  function lsRemove(key) { try { localStorage.removeItem(key); } catch (e) {} }

  /* ======================================================================
     v1.2 GA4 이벤트 · Supabase 실연동 도우미
     ====================================================================== */
  function trackEvent(name, params) {
    try {
      if (typeof window.gtag !== "function") return;
      var p = {};
      if (params) {
        for (var k in params) {
          if (Object.prototype.hasOwnProperty.call(params, k)) p[k] = params[k];
        }
      }
      if (GA4_ID) p.send_to = GA4_ID;
      window.gtag("event", name, p);
    } catch (e) {}
  }

  function sbConfigured() { return !!(SB_URL && SB_KEY); }

  function sbInsert(table, payload) {
    if (!sbConfigured()) return Promise.resolve({ ok: false, status: 0, skipped: true });
    return fetch(SB_URL + "/rest/v1/" + table, {
      method: "POST",
      headers: {
        "apikey": SB_KEY,
        "Authorization": "Bearer " + SB_KEY,
        "Content-Type": "application/json",
        "Prefer": "return=minimal"
      },
      body: JSON.stringify(payload)
    }).then(function (res) {
      var ok = res.status === 201 || res.status === 200 || res.status === 204;
      return { ok: ok, status: res.status };
    }).catch(function () {
      return { ok: false, status: 0 };
    });
  }

  function setConnBadge(mode) {
    var el = document.getElementById("conn-badge");
    if (!el) return;
    var live = mode !== "local" && sbConfigured();
    el.textContent = live ? "서버 연결됨 · Supabase" : "로컬 임시 저장";
    el.className = "conn-badge" + (live ? "" : " is-local");
    el.setAttribute("data-state", live ? "live" : "local");
  }

  function initConnBadge() {
    var tools = document.querySelector(".header-tools");
    if (!tools) return;
    var el = document.getElementById("conn-badge");
    if (!el) {
      el = document.createElement("span");
      el.id = "conn-badge";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      el.title = sbConfigured()
        ? "사전 견적 요청서·입점 신청은 Supabase 서버에 안전하게 접수됩니다. 전송 실패 시에만 이 브라우저에 임시 저장됩니다."
        : "서버 미연결 · 이 브라우저에만 임시 저장됩니다.";
      tools.insertBefore(el, tools.firstChild);
    }
    setConnBadge(sbConfigured() ? "live" : "local");
  }

  function initOutboundTracking() {
    document.addEventListener("click", function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
      if (!a) return;
      var href = a.getAttribute("href") || "";
      if (href.indexOf("tel:") === 0) {
        trackEvent("tel_click", { link_scope: a.closest("#help") ? "help" : "page" });
      } else if (/^https?:\/\//i.test(href) && a.getAttribute("target") === "_blank") {
        var host = "";
        try { host = new URL(href).hostname; } catch (e) {}
        trackEvent("portal_click", { domain: host });
      }
    });
  }

  /* ======================================================================
     테마 (기본 = 밝은 테마, 다크는 헤더 🌙/☀️ 토글 · localStorage evd_theme)
     ====================================================================== */
  function initTheme() {
    var btn = document.getElementById("theme-toggle");
    if (!btn) return;
    function readMode() {
      var mode = "light";
      try { if (localStorage.getItem(LS_THEME) === "dark") mode = "dark"; } catch (e) {}
      return mode;
    }
    function apply(mode) {
      if (mode === "dark") document.documentElement.setAttribute("data-theme", "dark");
      else document.documentElement.setAttribute("data-theme", "light");
      var dark = mode === "dark";
      btn.textContent = dark ? "☀️" : "🌙";
      btn.setAttribute("aria-pressed", dark ? "true" : "false");
      btn.setAttribute("aria-label", dark ? "밝은 테마로 전환" : "다크모드로 전환");
      btn.setAttribute("title", dark ? "밝은 테마로 전환" : "다크모드로 전환");
    }
    var mode = readMode();
    apply(mode);
    btn.addEventListener("click", function () {
      mode = mode === "dark" ? "light" : "dark";
      apply(mode);
      try { localStorage.setItem(LS_THEME, mode); } catch (e) {}
    });
  }

  /* ======================================================================
     복사 · 다운로드 도우미
     ====================================================================== */
  function fallbackCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "0";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function downloadJSON(filename, obj) {
    try {
      var blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try { URL.revokeObjectURL(url); } catch (e) {}
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 800);
      return true;
    } catch (e) { return false; }
  }

  /* ======================================================================
     10초 비교 진단기 (index.html)
     ====================================================================== */
  var DIAG = {
    data: null,
    sel: { brand: "german3", warranty: "near_expiry", symptom: "battery", part: "unknown" }
  };

  function findById(list, id) {
    if (!list) return null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function computeDiag(data, brandId, warrantyId, symptomId, partId) {
    if (!data) return null;
    var brand = findById(data.brands, brandId);
    var warranty = findById(data.warranty, warrantyId);
    var symptom = findById(data.symptoms, symptomId);
    var part = findById(data.parts, partId);
    if (!brand || !warranty || !symptom || !part) return null;
    var brandNote = symptom.brand_notes ? symptom.brand_notes[brandId] : "";
    if (!brandNote) return null;
    var checks = (symptom.priority_checks || []).map(function (c) { return { title: c.title, desc: c.desc }; });
    var official = (symptom.official || []).slice();
    var priv = (symptom.private || []).slice();
    var checkpoints = (symptom.checkpoints || []).slice();
    var reg = symptom.registration || {};
    var regTypes = (reg.types || []).slice();
    var caution = reg.caution || "";
    var ok = checks.length === 3 && !!checks[0].title && !!checks[0].desc &&
      official.length >= 2 && priv.length >= 2 && checkpoints.length >= 2 &&
      !!symptom.range_note && !!symptom.warranty_extra && regTypes.length >= 1 && !!caution &&
      !!warranty.headline && !!warranty.body && !!part.note && !!brand.note &&
      !!symptom.tagline && !!symptom.label && !!brand.label && !!warranty.label && !!part.label;
    var res = {
      ok: ok,
      combo: [brandId, warrantyId, symptomId, partId].join("/"),
      brand: { id: brand.id, label: brand.label, note: brand.note },
      warranty: { id: warranty.id, label: warranty.label, headline: warranty.headline, body: warranty.body, extra: symptom.warranty_extra },
      symptom: { id: symptom.id, label: symptom.label, tagline: symptom.tagline },
      part: { id: part.id, label: part.label, note: part.note },
      priority_checks: checks,
      official: official,
      private: priv,
      checkpoints: checkpoints,
      range_note: symptom.range_note,
      brand_note: brandNote,
      registration: { types: regTypes, caution: caution }
    };
    res.signature = [
      res.brand.label, res.warranty.label, res.warranty.headline, res.symptom.label, res.part.label,
      res.brand_note, res.part.note, res.priority_checks[0].title, res.registration.types.join(",")
    ].join("|");
    return res;
  }

  function diagCombos(data) {
    var list = [];
    data.brands.forEach(function (b) {
      data.warranty.forEach(function (w) {
        data.symptoms.forEach(function (s) {
          data.parts.forEach(function (p) {
            list.push([b.id, w.id, s.id, p.id]);
          });
        });
      });
    });
    return list;
  }

  function renderDiag() {
    var out = $("#diag-output");
    if (!out || !DIAG.data) return;
    var r = computeDiag(DIAG.data, DIAG.sel.brand, DIAG.sel.warranty, DIAG.sel.symptom, DIAG.sel.part);
    if (!r) {
      out.innerHTML = '<div class="diag-loading">선택값을 확인할 수 없습니다. 항목을 다시 선택해 주세요.</div>';
      out.setAttribute("data-ready", "0");
      out.setAttribute("data-combo", "");
      return;
    }
    var prio = r.priority_checks.map(function (c, i) {
      return '<div class="prio-card' + (i === 0 ? " is-top1" : "") + '">' +
        '<span class="prio-no">우선순위 ' + (i + 1) + "</span>" +
        '<h4 class="prio-title">' + esc(c.title) + "</h4>" +
        '<p class="prio-desc">' + esc(c.desc) + "</p>" +
        "</div>";
    }).join("");
    var official = r.official.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("");
    var priv = r.private.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("");
    var cps = r.checkpoints.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("");
    var types = r.registration.types.map(function (t) { return '<span class="tag tag-line">' + esc(t) + "</span>"; }).join("");

    out.setAttribute("data-combo", r.combo);
    out.setAttribute("data-ready", "1");
    out.innerHTML =
      '<div class="diag-summary" id="diag-summary" data-testid="diag-summary">' +
        '<span class="tag tag-info">' + esc(r.brand.label) + "</span>" +
        '<span class="tag tag-info">' + esc(r.warranty.label) + "</span>" +
        '<span class="tag tag-info">' + esc(r.symptom.label) + "</span>" +
        '<span class="tag tag-info">' + esc(r.part.label) + "</span>" +
        '<span class="hint">기준일 ' + esc(DIAG.data.meta.as_of) + " · 참고용 구조 안내(고정 금액 아님)</span>" +
      "</div>" +
      '<div class="diag-block">' +
        '<h3 class="diag-block-title">① 점검 우선순위 3가지 <span class="hint">부품 통교체 전에 먼저 확인할 항목</span></h3>' +
        '<p class="hint">' + esc(r.symptom.tagline) + "</p>" +
        '<div class="quiz-result" id="diag-priorities">' + prio + "</div>" +
      "</div>" +
      '<div class="diag-block">' +
        '<h3 class="diag-block-title">② 공식 서비스센터 vs 등록 전문 사설 — 비용 구조 차이</h3>' +
        '<div class="cost-grid">' +
          '<div class="cost-col cost-official"><h4>🏢 공식 서비스센터 비용 구조</h4><ul id="diag-official">' + official + "</ul></div>" +
          '<div class="cost-col cost-private"><h4>🔧 등록 전문 사설 비용 구조</h4><ul id="diag-private">' + priv + "</ul></div>" +
        "</div>" +
        '<p class="diag-note"><b>확인 필요 범위:</b> <span id="diag-range">' + esc(r.range_note) + "</span></p>" +
        '<ul class="tight" id="diag-checkpoints">' + cps + "</ul>" +
        '<p class="diag-note" id="diag-part"><b>부품 기준 · ' + esc(r.part.label) + ":</b> " + esc(r.part.note) + "</p>" +
        '<p class="diag-note" id="diag-brand"><b>차량 구분 참고 · ' + esc(r.brand.label) + ":</b> " + esc(r.brand_note) + "</p>" +
      "</div>" +
      '<div class="diag-block" data-testid="diag-warranty">' +
        '<div class="notice notice-warn" id="diag-warranty-box">' +
          '<span class="notice-title">🛡️ ' + esc(r.warranty.headline) + "</span>" +
          '<p class="body-text">' + esc(r.warranty.body) + "</p>" +
          '<p class="hint">' + esc(r.warranty.extra) + "</p>" +
        "</div>" +
      "</div>" +
      '<div class="diag-block" data-testid="diag-registration">' +
        '<div class="notice notice-info">' +
          '<span class="notice-title">🏷️ 정비업 등록 구분 안내</span>' +
          '<div class="reg-types" id="diag-reg-types">' + types + "</div>" +
          '<p class="body-text" id="diag-reg-caution">' + esc(r.registration.caution) + "</p>" +
          '<p class="hint">등록 유형별 작업 범위는 <a href="quote-guide.html#scope">정비견적서 가이드</a>에서, 무등록 정비 신고는 <a href="legal.html#unregistered">법적 고지</a>에서 확인하세요.</p>' +
        "</div>" +
      "</div>";
  }

  function setDiagOption(group, value) {
    var step = $('.quiz-step[data-group="' + group + '"]');
    if (!step) return false;
    var chips = $all(".chip", step);
    var matched = false;
    chips.forEach(function (chip) { if (chip.getAttribute("data-value") === value) matched = true; });
    if (!matched) return false;
    DIAG.sel[group] = value;
    chips.forEach(function (chip) {
      var on = chip.getAttribute("data-value") === value;
      chip.classList.toggle("is-active", on);
      chip.setAttribute("aria-pressed", on ? "true" : "false");
    });
    if (DIAG.data) renderDiag();
    return true;
  }

  function initDiag() {
    var card = $("#diagnostic");
    if (!card) return;
    $all(".quiz-step[data-group]").forEach(function (step) {
      var group = step.getAttribute("data-group");
      $all(".chip", step).forEach(function (chip) {
        chip.addEventListener("click", function () {
          setDiagOption(group, chip.getAttribute("data-value"));
          trackEvent("diag_complete", {
            tool: "repair_diag",
            brand: DIAG.sel.brand, warranty: DIAG.sel.warranty, symptom: DIAG.sel.symptom, part: DIAG.sel.part
          });
        });
      });
    });
    $all("[data-preset-symptom]").forEach(function (el) {
      el.addEventListener("click", function () {
        setDiagOption("symptom", el.getAttribute("data-preset-symptom"));
      });
    });

    fetch("data/repair_guides_2026.json", { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        DIAG.data = data;
        window.JEONGBIMATE_DIAG = {
          data: data,
          compute: function (b, w, s, p) { return computeDiag(data, b, w, s, p); },
          allCombos: function () { return diagCombos(data); },
          current: function () {
            return {
              sel: { brand: DIAG.sel.brand, warranty: DIAG.sel.warranty, symptom: DIAG.sel.symptom, part: DIAG.sel.part },
              combo: [DIAG.sel.brand, DIAG.sel.warranty, DIAG.sel.symptom, DIAG.sel.part].join("/")
            };
          },
          select: function (b, w, s, p) {
            if (b) setDiagOption("brand", b);
            if (w) setDiagOption("warranty", w);
            if (s) setDiagOption("symptom", s);
            if (p) setDiagOption("part", p);
            return window.JEONGBIMATE_DIAG.current();
          }
        };
        renderDiag();
      })
      .catch(function () {
        var out = $("#diag-output");
        if (out) {
          out.innerHTML = '<div class="diag-loading">진단 데이터를 불러오지 못했습니다. 로컬 HTTP 서버로 열었는지 확인해 주세요. (예: python3 -m http.server)</div>';
          out.setAttribute("data-ready", "0");
        }
      });
  }

  /* ======================================================================
     3문항 사전 견적 요청서 (index.html · localStorage evd_leads)
     ====================================================================== */
  var leadPreview = { id: null, summary: "" };

  function readLeads() {
    var v = lsGetJSON(LS_LEADS, []);
    return Array.isArray(v) ? v : [];
  }
  function writeLeads(list) { return lsSetJSON(LS_LEADS, list); }

  function buildLeadSummary(lead) {
    var lines = [];
    lines.push("[정비메이트 사전 견적 요청서]");
    lines.push("작성일: " + lead.created_at_local);
    lines.push("────────────────────────");
    lines.push("① 차량·증상: " + lead.vehicle);
    lines.push("② 방문 가능 권역: " + lead.region);
    lines.push("③ 연락처: " + lead.contact);
    lines.push("────────────────────────");
    var r = DIAG.data ? computeDiag(DIAG.data, lead.brand, lead.warranty, lead.symptom, lead.part) : null;
    if (r) {
      lines.push("진단 선택: " + r.brand.label + " · " + r.warranty.label + " · " + r.symptom.label + " · " + r.part.label);
      lines.push("점검 우선순위 3가지:");
      r.priority_checks.forEach(function (c, i) { lines.push("  " + (i + 1) + ") " + c.title); });
      lines.push("보증 확인: " + r.warranty.headline);
    }
    lines.push("요청사항: 자동차관리법 제58조에 따른 서면 정비견적서(부품 구분: 순정/OEM/재생 · 부품비·공임비 분리 · 작업 보증 기간 포함) 발급 가능 여부");
    lines.push("※ 참고용 요청서입니다. 실제 견적은 실차 진단 후 달라질 수 있으며, 정비메이트는 직접 정비를 수행하지 않습니다.");
    if (lead.serverState === "ok") lines.push("※ 이 요청서는 서버(Supabase)에 안전하게 접수·저장되었습니다.");
    else if (lead.serverState === "local") lines.push("※ 서버 전송에 실패해 이 브라우저(localStorage)에만 임시 저장되었습니다. 다시 시도할 수 있습니다.");
    else lines.push("※ 이 요청서는 이 브라우저(localStorage)에 먼저 백업 저장되었습니다.");
    return lines.join("\n");
  }

  function initLead() {
    var form = $("#lead-form");
    if (!form) return;
    var msg = $("#lead-msg");
    var out = $("#lead-output");
    var summaryEl = $("#lead-summary");
    var metaEl = $("#lead-saved-meta");
    var historyEl = $("#lead-history");
    var historyList = $("#lead-history-list");
    var historyMeta = $("#lead-history-meta");

    function setMsg(text, cls) {
      if (!msg) return;
      msg.textContent = text;
      msg.className = "form-msg " + (cls || "hint");
    }

    function renderHistory() {
      if (!historyEl || !historyList) return;
      var list = readLeads();
      if (!list.length) {
        historyEl.hidden = true;
        historyList.innerHTML = "";
        return;
      }
      historyEl.hidden = false;
      if (historyMeta) historyMeta.textContent = "총 " + list.length + "건 · 최신 5건 표시 · 이 브라우저(localStorage)에만 저장됨";
      historyList.innerHTML = list.slice(0, 5).map(function (lead) {
        return '<div class="saved-item">' +
          '<span class="saved-meta"><b>' + esc(lead.created_at_local || "") + "</b> · " + esc(lead.vehicle || "") + " / " + esc(lead.region || "") + "</span>" +
          '<button type="button" class="btn btn-small saved-view" data-id="' + esc(lead.id) + '">보기</button>' +
          "</div>";
      }).join("");
      $all(".saved-view", historyList).forEach(function (btn) {
        btn.addEventListener("click", function () {
          var id = btn.getAttribute("data-id");
          var list = readLeads();
          var found = null;
          for (var i = 0; i < list.length; i++) if (list[i].id === id) found = list[i];
          if (!found) return;
          leadPreview.id = found.id;
          leadPreview.summary = found.summary || "";
          summaryEl.textContent = leadPreview.summary;
          out.hidden = false;
          metaEl.textContent = "저장된 요청서 불러옴 · " + (found.created_at_local || "") + " · 이 브라우저에만 저장됨";
        });
      });
    }

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var vehicle = $("#lead-vehicle").value.trim();
      var region = $("#lead-region").value.trim();
      var contact = $("#lead-contact").value.trim();
      var consentEl = $("#lead-consent");
      if (vehicle.length < 2) { setMsg("1) 차량 연식·모델명·증상 한 줄을 입력해 주세요.", "is-error"); $("#lead-vehicle").focus(); return; }
      if (region.length < 2) { setMsg("2) 방문 가능 권역(시/군/구)을 입력해 주세요.", "is-error"); $("#lead-region").focus(); return; }
      if (contact.length < 4) { setMsg("3) 연락을 받을 연락처를 입력해 주세요.", "is-error"); $("#lead-contact").focus(); return; }
      if (!consentEl.checked) { setMsg("개인정보 수집·이용 동의에 체크해 주세요. (서버 접수·브라우저 백업에 사용됩니다)", "is-error"); consentEl.focus(); return; }

      var now = new Date();
      var lead = {
        id: "evd_" + now.getTime(),
        created_at: now.toISOString(),
        created_at_local: stamp(now),
        vehicle: vehicle,
        region: region,
        contact: contact,
        brand: DIAG.sel.brand,
        warranty: DIAG.sel.warranty,
        symptom: DIAG.sel.symptom,
        part: DIAG.sel.part,
        serverState: "pending"
      };
      lead.summary = buildLeadSummary(lead);
      var list = readLeads();
      list.unshift(lead);
      if (list.length > MAX_LEADS) list = list.slice(0, MAX_LEADS);
      var saved = writeLeads(list);

      leadPreview.id = lead.id;
      leadPreview.summary = lead.summary;
      summaryEl.textContent = lead.summary;
      out.hidden = false;
      metaEl.textContent = saved
        ? ("브라우저 백업 완료 · 서버로 전송 중 · " + lead.created_at_local + " · 총 " + list.length + "건")
        : ("브라우저 저장에 실패했지만 요청서는 생성되었습니다 · " + lead.created_at_local);
      setMsg(saved ? "서버로 전송 중입니다…" : "요청서는 만들어졌지만 브라우저 저장에 실패했습니다. 요약을 직접 복사해 두세요.", saved ? "hint" : "is-error");
      renderHistory();

      var submitBtn = $("#lead-submit");
      if (submitBtn) submitBtn.disabled = true;
      var payload = {
        vehicle: vehicle.slice(0, 120),
        region: region.slice(0, 80),
        contact: contact.slice(0, 100),
        brand: lead.brand || null,
        warranty: lead.warranty || null,
        symptom: lead.symptom || null,
        part: lead.part || null,
        summary: String(lead.summary || "").slice(0, 800),
        consent: true,
        source: "lead_form",
        status: "new"
      };
      sbInsert(CFG.TABLE_LEADS || "car_leads", payload).then(function (r) {
        if (submitBtn) submitBtn.disabled = false;
        lead.serverState = r.ok ? "ok" : "local";
        lead.summary = buildLeadSummary(lead);
        var cur = readLeads();
        for (var i = 0; i < cur.length; i++) if (cur[i].id === lead.id) cur[i] = lead;
        writeLeads(cur);
        if (leadPreview.id === lead.id) {
          leadPreview.summary = lead.summary;
          summaryEl.textContent = lead.summary;
        }
        if (r.ok) {
          if (metaEl) metaEl.textContent = "서버 접수 완료 · Supabase 저장됨 · " + lead.created_at_local + " · 총 " + cur.length + "건";
          setMsg(MSG_OK, "is-ok");
          setConnBadge("live");
        } else {
          if (metaEl) metaEl.textContent = "임시 저장됨 · 이 브라우저(localStorage · evd_leads)에만 저장됨 · " + lead.created_at_local + " · 총 " + cur.length + "건";
          setMsg(MSG_LOCAL, "is-error");
          setConnBadge("local");
        }
        renderHistory();
        trackEvent("lead_submit", { form: "car_leads", result: r.ok ? "server" : (sbConfigured() ? "fallback" : "local") });
      });
    });

    var resetBtn = $("#lead-reset");
    if (resetBtn) resetBtn.addEventListener("click", function () {
      form.reset();
      setMsg("입력값을 지웠습니다. 저장된 요청서는 아래 목록에서 삭제할 수 있습니다.", "hint");
    });

    var copyBtn = $("#lead-copy");
    if (copyBtn) copyBtn.addEventListener("click", function () {
      var text = leadPreview.summary || summaryEl.textContent || "";
      copyText(text).then(function (ok) {
        setMsg(ok ? "요청서 요약을 클립보드에 복사했습니다." : "복사가 차단되었습니다 — 요약 영역을 길게 눌러 직접 복사해 주세요.", ok ? "is-ok" : "hint");
      });
    });

    var downBtn = $("#lead-download");
    if (downBtn) downBtn.addEventListener("click", function () {
      var list = readLeads();
      var lead = null;
      if (leadPreview.id) {
        for (var i = 0; i < list.length; i++) if (list[i].id === leadPreview.id) lead = list[i];
      }
      if (!lead && list.length) {
        lead = list[0];
        leadPreview.id = lead.id;
        leadPreview.summary = lead.summary || "";
        summaryEl.textContent = leadPreview.summary;
        out.hidden = false;
      }
      if (!lead) { setMsg("먼저 사전 견적 요청서를 만들어 주세요.", "is-error"); return; }
      var ok = downloadJSON("jeongbimate_quote_request.json", lead);
      setMsg(ok ? "요청서 JSON 파일을 내려받았습니다." : "다운로드를 시작하지 못했습니다.", ok ? "is-ok" : "is-error");
    });

    var clearAll = function (message) {
      lsRemove(LS_LEADS);
      leadPreview.id = null;
      leadPreview.summary = "";
      if (out) out.hidden = true;
      if (summaryEl) summaryEl.textContent = "";
      renderHistory();
      if (message) setMsg(message, "is-ok");
    };

    var clearBtn = $("#lead-clear");
    if (clearBtn) clearBtn.addEventListener("click", function () {
      clearAll("이 브라우저에 저장된 사전 견적 요청서를 모두 삭제했습니다.");
    });

    renderHistory();
  }

  /* ======================================================================
     EV 체크리스트 (ev-check.html · localStorage evd_ev_check)
     ====================================================================== */
  function initChecklist() {
    var items = $all(".evc-item input[data-key]");
    if (!items.length) return;
    var TOTAL = items.length;
    var state = lsGetJSON(LS_CHECK, {});
    if (!state || typeof state !== "object" || Array.isArray(state)) state = {};

    function refresh() {
      var done = 0;
      items.forEach(function (inp) {
        var k = inp.getAttribute("data-key");
        var on = !!state[k];
        inp.checked = on;
        var label = inp.closest ? inp.closest(".evc-item") : null;
        if (label) label.classList.toggle("is-done", on);
        if (on) done++;
      });
      var txt = "점검 완료 " + done + " / " + TOTAL;
      var pt = $("#evc-progress-text");
      if (pt) pt.textContent = txt;
      var bar = $("#evc-progress-bar");
      if (bar) bar.style.width = Math.round((done / TOTAL) * 100) + "%";
      var ppr = $("#evc-print-progress");
      if (ppr) ppr.textContent = done + " / " + TOTAL + " 항목";
    }

    items.forEach(function (inp) {
      inp.addEventListener("change", function () {
        var k = inp.getAttribute("data-key");
        if (inp.checked) state[k] = true;
        else delete state[k];
        lsSetJSON(LS_CHECK, state);
        refresh();
      });
    });

    var reset = $("#evc-reset");
    if (reset) reset.addEventListener("click", function () {
      state = {};
      lsRemove(LS_CHECK);
      refresh();
    });

    var printBtn = $("#evc-print");
    if (printBtn) printBtn.addEventListener("click", function () {
      var d = $("#evc-date");
      if (d) d.textContent = stamp(new Date());
      refresh();
      window.print();
    });

    var d0 = $("#evc-date");
    if (d0) d0.textContent = stamp(new Date());
    window.addEventListener("beforeprint", function () {
      var d = $("#evc-date");
      if (d) d.textContent = stamp(new Date());
      refresh();
    });

    refresh();
  }

  /* ======================================================================
     입점 신청 초안 빌더 (partners.html · localStorage evd_partner_draft)
     ====================================================================== */
  var EV_LABELS = {
    "": "(미선택)",
    ev_limited: "EV 일부 가능(상담 필요)",
    ev_yes: "EV 가능(전기차 한정 등록·고전압 교육·장비 보유)",
    ev_no: "EV 작업 안 함"
  };

  function collectPartnerForm() {
    function v(id) { var el = document.getElementById(id); return el ? String(el.value || "").trim() : ""; }
    var safety = document.getElementById("pb-evsafety");
    return {
      shop_name: v("pb-name"),
      region: v("pb-region"),
      license_type: v("pb-type"),
      license_no: v("pb-licno"),
      specialty: v("pb-specialty"),
      ev_status: v("pb-ev"),
      ev_safety: !!(safety && safety.checked),
      intro: v("pb-intro")
    };
  }

  function buildPartnerDraft(d, savedLabel) {
    function f(x) { return x ? x : "(미입력)"; }
    var lines = [];
    lines.push("[정비메이트 입점 신청 초안]");
    lines.push("저장일: " + (savedLabel || stamp(new Date())));
    lines.push("────────────────────────");
    lines.push("· 정비소명: " + f(d.shop_name));
    lines.push("· 권역(시/군/구): " + f(d.region));
    lines.push("· 자동차정비업 등록 유형: " + f(d.license_type));
    lines.push("· 등록번호: " + f(d.license_no));
    lines.push("· 전문 분야·브랜드: " + f(d.specialty));
    lines.push("· EV 작업: " + (EV_LABELS[d.ev_status] || "(미선택)"));
    lines.push("· 고전압 안전교육·절연장비: " + (d.ev_safety ? "확인(보유)" : "미확인"));
    lines.push("· 한 줄 소개: " + f(d.intro));
    lines.push("────────────────────────");
    lines.push("제출 서류: 사업자등록증 · 자동차정비업 등록증 사본 · (EV) 고전압 교육·절연장비 목록 · 배상책임보험 증서");
    lines.push("※ 등록 유형별 작업 허용 범위(시행규칙 제131조·별표 26)를 초과하는 작업은 입점·연결 대상에서 제외됩니다.");
    if (d.serverState === "ok") lines.push("※ 이 초안은 서버(Supabase)에 안전하게 접수·저장되었습니다. (브라우저 백업: localStorage · evd_partner_draft)");
    else if (d.serverState === "local") lines.push("※ 서버 전송에 실패해 이 브라우저(localStorage · evd_partner_draft)에만 임시 저장되었습니다. 다시 시도할 수 있습니다.");
    else lines.push("※ 이 초안은 브라우저(localStorage · evd_partner_draft)에 자동 저장됩니다. '초안 저장'을 누르면 서버(Supabase)로도 접수됩니다.");
    return lines.join("\n");
  }

  function initPartners() {
    var builder = $("#partner-builder");
    if (!builder) return;
    var draftEl = $("#pb-draft");
    var metaEl = $("#pb-saved-meta");
    var msgEl = $("#pb-msg");
    var ids = ["pb-name", "pb-region", "pb-type", "pb-licno", "pb-specialty", "pb-ev", "pb-evsafety", "pb-intro"];
    var savedAt = null;
    var lastServerState = "";

    function setMsg(text, cls) {
      if (!msgEl) return;
      msgEl.textContent = text;
      msgEl.className = "form-msg " + (cls || "hint");
    }
    function updatePreview() {
      var d = collectPartnerForm();
      if (lastServerState) d.serverState = lastServerState;
      draftEl.textContent = buildPartnerDraft(d, savedAt || (stamp(new Date()) + " (작성 중)"));
    }
    function saveDraft(silent) {
      var d = collectPartnerForm();
      savedAt = stamp(new Date());
      d._saved_at = savedAt;
      if (lastServerState) d.serverState = lastServerState;
      var ok = lsSetJSON(LS_DRAFT, d);
      if (metaEl && !silent) metaEl.textContent = ok ? ("브라우저 백업 완료 · " + savedAt + " · 서버 접수는 '초안 저장' 버튼") : "브라우저 저장에 실패했습니다.";
      updatePreview();
      if (!silent) setMsg(ok ? "입점 신청 초안을 이 브라우저에 백업했습니다. '초안 저장'을 누르면 서버로 접수됩니다." : "브라우저 저장에 실패했습니다.", ok ? "is-ok" : "is-error");
      return ok;
    }

    function submitPartner() {
      var d = collectPartnerForm();
      if (d.shop_name.length < 2) { setMsg("정비소명(사업자등록증 상호)을 2자 이상 입력해 주세요.", "is-error"); return; }
      if (d.region.length < 1) { setMsg("권역(시/군/구)을 입력해 주세요.", "is-error"); return; }
      savedAt = stamp(new Date());
      d._saved_at = savedAt;
      d.serverState = "pending";
      lastServerState = "pending";
      var ok = lsSetJSON(LS_DRAFT, d);
      if (!ok) { setMsg("브라우저 저장에 실패했습니다.", "is-error"); return; }
      updatePreview();
      if (metaEl) metaEl.textContent = "브라우저 백업 완료 · 서버로 전송 중 · " + savedAt;
      setMsg("저장 중… 서버로 전송 중입니다…", "hint");
      var btn = $("#pb-save");
      if (btn) btn.disabled = true;

      var payload = {
        shop_name: d.shop_name.slice(0, 80),
        region: d.region.slice(0, 80),
        license_type: d.license_type ? d.license_type.slice(0, 60) : null,
        license_no: d.license_no ? d.license_no.slice(0, 60) : null,
        specialty: d.specialty ? d.specialty.slice(0, 200) : null,
        ev_status: d.ev_status ? d.ev_status.slice(0, 40) : null,
        ev_safety: !!d.ev_safety,
        intro: d.intro ? d.intro.slice(0, 1000) : null,
        consent: true,
        status: "pending"
      };
      sbInsert(CFG.TABLE_SHOPS || "car_shops", payload).then(function (r) {
        if (btn) btn.disabled = false;
        var st = r.ok ? "ok" : "local";
        lastServerState = st;
        var cur = lsGetJSON(LS_DRAFT, {}) || {};
        cur.serverState = st;
        lsSetJSON(LS_DRAFT, cur);
        updatePreview();
        if (r.ok) {
          if (metaEl) metaEl.textContent = "서버 접수 완료 · Supabase 저장됨 · " + savedAt;
          setMsg(MSG_OK, "is-ok");
          setConnBadge("live");
        } else {
          if (metaEl) metaEl.textContent = "임시 저장됨 · 이 브라우저(evd_partner_draft)에만 저장됨 · " + savedAt;
          setMsg(MSG_LOCAL, "is-error");
          setConnBadge("local");
        }
        trackEvent("partner_submit", { form: "car_shops", result: r.ok ? "server" : (sbConfigured() ? "fallback" : "local") });
      });
    }

    var stored = lsGetJSON(LS_DRAFT, null);
    if (stored && typeof stored === "object") {
      savedAt = stored._saved_at || null;
      lastServerState = stored.serverState || "";
      if (stored.shop_name && $("#pb-name")) $("#pb-name").value = stored.shop_name;
      if (stored.region && $("#pb-region")) $("#pb-region").value = stored.region;
      if (stored.license_type && $("#pb-type")) $("#pb-type").value = stored.license_type;
      if (stored.license_no && $("#pb-licno")) $("#pb-licno").value = stored.license_no;
      if (stored.specialty && $("#pb-specialty")) $("#pb-specialty").value = stored.specialty;
      if (stored.ev_status && $("#pb-ev")) $("#pb-ev").value = stored.ev_status;
      if (stored.ev_safety && $("#pb-evsafety")) $("#pb-evsafety").checked = true;
      if (stored.intro && $("#pb-intro")) $("#pb-intro").value = stored.intro;
      if (metaEl) metaEl.textContent = "이 브라우저에 백업된 초안을 불러왔습니다 · " + (savedAt || "");
    } else if (metaEl) {
      metaEl.textContent = "아직 저장된 초안이 없습니다. 입력하면 자동 저장됩니다.";
    }
    updatePreview();

    ids.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      var evt = el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input";
      el.addEventListener(evt, function () {
        saveDraft(true);
      });
    });

    var saveBtn = $("#pb-save");
    if (saveBtn) saveBtn.addEventListener("click", function () { submitPartner(); });

    var copyBtn = $("#pb-copy");
    if (copyBtn) copyBtn.addEventListener("click", function () {
      copyText(draftEl.textContent || "").then(function (ok) {
        setMsg(ok ? "입점 신청 초안을 클립보드에 복사했습니다." : "복사가 차단되었습니다 — 초안 영역을 길게 눌러 직접 복사해 주세요.", ok ? "is-ok" : "hint");
      });
    });

    var downBtn = $("#pb-download");
    if (downBtn) downBtn.addEventListener("click", function () {
      var d = collectPartnerForm();
      d._saved_at = savedAt || null;
      d.draft_text = draftEl.textContent || "";
      var ok = downloadJSON("jeongbimate_partner_draft.json", d);
      setMsg(ok ? "입점 신청 초안 JSON 파일을 내려받았습니다." : "다운로드를 시작하지 못했습니다.", ok ? "is-ok" : "is-error");
    });

    var clearBtn = $("#pb-clear");
    if (clearBtn) clearBtn.addEventListener("click", function () {
      lsRemove(LS_DRAFT);
      savedAt = null;
      lastServerState = "";
      ids.forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        if (el.type === "checkbox") el.checked = false;
        else el.value = "";
      });
      if (metaEl) metaEl.textContent = "저장된 초안을 삭제했습니다. 아직 저장된 초안이 없습니다.";
      updatePreview();
      setMsg("이 브라우저에 저장된 입점 초안을 삭제했습니다.", "is-ok");
    });
  }

  /* ======================================================================
     개인정보처리방침 — 로컬 저장 삭제 버튼 (legal.html)
     ====================================================================== */
  function initPrivacyTools() {
    var map = [
      ["privacy-clear-leads", LS_LEADS, "사전 견적 요청서(evd_leads)"],
      ["privacy-clear-check", LS_CHECK, "EV 체크리스트 진행(evd_ev_check)"],
      ["privacy-clear-draft", LS_DRAFT, "입점 초안(evd_partner_draft)"]
    ];
    map.forEach(function (row) {
      var btn = document.getElementById(row[0]);
      if (!btn) return;
      btn.addEventListener("click", function () {
        lsRemove(row[1]);
        btn.textContent = "삭제 완료 ✓ (" + row[2] + ")";
        btn.disabled = true;
      });
    });
  }

  /* ======================================================================
     v1.1 바로 해결 — 통화 질문 복사·체크
     ====================================================================== */
  function initHelpCenter() {
    var root = document.getElementById("help");
    if (!root) return;
    var statusEl = document.getElementById("help-copy-status");
    var countEl = document.getElementById("help-check-count");
    var qEls = $all(".help-q", root);
    function qText(q) {
      var t = q.querySelector(".help-q-text");
      return t ? t.textContent.replace(/\s+/g, " ").trim() : "";
    }
    function allText() {
      return qEls.map(function (q, i) { return (i + 1) + ". " + qText(q); }).join("\n");
    }
    function setStatus(msg) { if (statusEl) statusEl.textContent = msg; }
    function flash(btn, msg) {
      setStatus(msg);
      if (!btn) return;
      if (!btn.getAttribute("data-label")) btn.setAttribute("data-label", btn.textContent);
      btn.textContent = "복사됨 ✓";
      window.setTimeout(function () {
        btn.textContent = btn.getAttribute("data-label");
      }, 1500);
    }
    function onCopy(text, btn, okMsg) {
      copyText(text).then(function (ok) {
        if (ok) flash(btn, okMsg);
        else setStatus("복사가 차단되었어요. 질문을 길게 눌러 직접 복사해 주세요.");
      });
    }
    $all(".help-q-copy", root).forEach(function (btn, idx) {
      btn.addEventListener("click", function () {
        var q = btn.closest ? btn.closest(".help-q") : null;
        onCopy(q ? qText(q) : "", btn, "질문 1개를 복사했습니다.");
        trackEvent("help_copy_question", { question_index: idx + 1 });
      });
    });
    var allBtn = document.getElementById("help-copy-all");
    if (allBtn) {
      allBtn.addEventListener("click", function () {
        onCopy(allText(), allBtn, "3질문 전체를 복사했습니다.");
        trackEvent("help_copy_all", { question_count: qEls.length });
      });
    }
    var checks = $all(".help-q-check", root);
    function updateCount() {
      var n = 0;
      checks.forEach(function (c) {
        if (c.checked) n += 1;
        var li = c.closest ? c.closest(".help-q") : null;
        if (li) li.classList.toggle("is-checked", !!c.checked);
      });
      if (countEl) countEl.textContent = n + " / " + checks.length;
    }
    checks.forEach(function (c) { c.addEventListener("change", updateCount); });
    updateCount();
  }

  /* ======================================================================
     부트스트랩
     ====================================================================== */
  function init() {
    var page = document.body.getAttribute("data-page") || "";
    document.documentElement.setAttribute("data-brand", (CFG && CFG.BRAND_NAME) || "정비메이트");
    initConnBadge();
    initOutboundTracking();
    initTheme();
    if (page === "home") { initDiag(); initLead(); }
    if (page === "ev-check") initChecklist();
    if (page === "partners") initPartners();
    initPrivacyTools();
    initHelpCenter();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
