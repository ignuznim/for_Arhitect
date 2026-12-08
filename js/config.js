/* 사이트 공통 설정 — 이 파일은 공개 사이트에 그대로 배포된다.
 *
 * vworldKey: 브이월드 인증키. 브이월드 키는 등록한 서비스 URL(vworldDomain)에서만 동작하도록
 *            제한되므로, 웹사이트용 키는 페이지에 포함하는 것이 브이월드의 정상 사용 방식이다.
 *            여기에 넣으면 모든 브라우저에서 따로 입력하지 않아도 된다.
 *            (설정 탭에서 브라우저별로 다른 키를 덮어쓸 수 있음)
 *
 * gh*: 프로젝트 저장 위치. 사이트와 같은 공개 저장소의 'data' 브랜치에 저장하되,
 *      프로젝트 내용은 브라우저에서 비밀번호로 암호화(AES-256-GCM)한 뒤 올린다.
 *      저장소에는 암호문만 남으므로 공개 저장소여도 내용을 읽을 수 없다.
 */
window.AP = window.AP || {};

AP.CONFIG = {
  vworldKey: 'A638927C-7881-4FDE-9358-A416510A1576',
  vworldDomain: 'https://ignuznim.github.io',
  ghRepo: 'ignuznim/for_Arhitect',
  ghBranch: 'data',
  ghPath: 'projects',
};
