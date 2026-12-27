/*!
 * data/config.js — 정비메이트(JeongbiMate) 공개 런타임 설정
 * · Supabase(mate-ops · ap-northeast-2 서울 리전) 실연동: 공개 publishable(anon) 키만 사용합니다.
 *   service_role 같은 비밀값은 절대 넣지 않습니다. (테이블 RLS: anon INSERT 전용 · SELECT/UPDATE/DELETE 차단)
 * · 사전 견적 요청서·입점 신청을 제출하면 브라우저 localStorage(evd_leads · evd_partner_draft)에 먼저 백업한 뒤
 *   Supabase REST(/rest/v1/car_leads · car_shops)로 POST 합니다. 전송 실패 시에만
 *   "이 브라우저에만 임시 저장"으로 정직하게 안내합니다.
 * · 체크리스트(evd_ev_check)와 테마(evd_theme)는 지금도 브라우저에만 저장됩니다.
 * · GA4는 GTM 컨테이너 없이 순수 gtag.js + 측정 ID만 사용합니다.
 * · 상표 변경에 대비해 표시 브랜드명을 여기에 모아 두었습니다(BRAND_NAME / BRAND_NAME_EN).
 */
window.JEONGBIMATE_CONFIG = {
  BRAND_NAME: "정비메이트",
  BRAND_NAME_EN: "JeongbiMate",
  SUPABASE_URL: "https://vkoolmpxemsuraadizkq.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_09CYo3B8iT6VTXELsK7REw_N5H-4msf",
  GA4_MEASUREMENT_ID: "G-X8EMM7FNKM",
  TABLE_LEADS: "car_leads",
  TABLE_SHOPS: "car_shops",
  MODE: "live",

  /* 수동 연결(컨시어지) 외부 연락처 슬롯 — 지금은 비워 둠(화면 미노출 · 추후 확장용) */
  CONCIERGE_CHANNEL_URL: "",
  CONCIERGE_LABEL: "",

  /* v1.3 내 주변 3곳 — 정식 입점 업체 슬롯(현재 빈 배열 · 화면에 안내 문구 미노출)
     · 형식: [{ name: "업체명", match: "이름 포함 문자열" }] 중 하나로 매칭되면
       카드 배지가 '정식 입점'으로 바뀌고 거리순보다 우선 정렬됩니다. */
  PARTNERS_LOCAL: []
};
