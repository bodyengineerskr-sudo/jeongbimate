/*!
 * data/config.js — 정비메이트(JeongbiMate) 공개 런타임 설정 스텁
 * · 현재는 "로컬 전용 모드"입니다. SUPABASE_URL 이 비어 있으면 어떤 네트워크 요청도 보내지 않습니다.
 * · 모든 입력값은 브라우저 localStorage(evd_leads · evd_ev_check · evd_partner_draft · evd_theme)에만 저장됩니다.
 * · 서버 연동 시에도 여기에는 공개(anon/publishable) 키만 넣고, service_role 같은 비밀값은 절대 넣지 않습니다.
 * · 상표 변경에 대비해 표시 브랜드명을 여기에 모아 두었습니다(BRAND_NAME / BRAND_NAME_EN).
 */
window.JEONGBIMATE_CONFIG = {
  BRAND_NAME: "정비메이트",
  BRAND_NAME_EN: "JeongbiMate",
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  TABLE_LEADS: "car_leads",
  TABLE_SHOPS: "car_shops",
  MODE: "local",

  /* 수동 연결(컨시어지) 외부 연락처 슬롯 — 지금은 비워 둠(화면 미노출 · 추후 확장용) */
  CONCIERGE_CHANNEL_URL: "",
  CONCIERGE_LABEL: ""
};
