# 자폭드론 피하기 — 실시간 멀티 채널 서버

친구들과 **같은 채널에 실시간으로 접속**해 자폭드론을 피해 다니며 **오늘의 랭킹 / 이번 주 랭킹(KST 기준)**을 함께 경쟁할 수 있는 `Node.js + Socket.IO` 패키지입니다.

## 1. 로컬에서 바로 실행해보기

```bash
npm install
npm start
```

브라우저에서 `http://localhost:3000`을 여러 창(또는 같은 와이파이의 휴대폰 IP)으로 열면 같은 채널에서 실시간으로 만날 수 있습니다.

## 2. 무료 공개 링크로 배포하기 (Render 기준 · 약 2분)

1. 이 폴더 전체를 **GitHub 저장소**에 업로드합니다.
2. [Render](https://render.com)에 로그인한 뒤 **New + → Web Service**를 선택합니다.
3. 방금 올린 GitHub 저장소를 연결하고 **Plan: Free**를 선택합니다.
   - Build Command: `npm install`
   - Start Command: `npm start`
4. **Create Web Service**를 누르면 몇 분 안에 `https://drone-evade-realtime.onrender.com` 같은 **실시간 멀티 공유 링크**가 생성됩니다.

## 3. 커스텀 채널 공유 팁

주소 뒤에 `?ch=우리끼리`를 붙여서 친구들에게 보내면 해당 전용 채널로 바로 합류할 수 있습니다.
