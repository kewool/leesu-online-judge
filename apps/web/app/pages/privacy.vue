<script setup lang="ts">
definePageMeta({ title: '개인정보처리방침' })

const updatedAt = '2026년 4월 16일'
</script>

<template>
  <div class="bg-background">
    <AppHeader />
    <main class="page-container">
      <div class="mx-auto max-w-4xl space-y-8">
        <div class="space-y-2">
          <h1 class="text-3xl font-bold">개인정보처리방침</h1>
          <p class="text-sm text-muted-foreground">최종 개정일 {{ updatedAt }}</p>
        </div>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">1. 수집하는 정보</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            서비스는 회원가입, 로그인, 채점, 랭킹, 게시판, 문제집, 1vs1 매칭, 고객 응대 과정에서 필요한 범위의 정보를 수집합니다.
          </p>
          <ul class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground">
            <li>계정 정보: 아이디, 닉네임, 이메일, 암호화된 비밀번호</li>
            <li>프로필 정보: 소개, 프로필 이미지, 공개 프로필 설정값</li>
            <li>서비스 이용 정보: 제출 코드, 채점 결과, 문제 풀이 기록, 투표, 게시글, 댓글, 좋아요, 문제집, 1vs1 기록</li>
            <li>접속 정보: 접속 일시, IP, 브라우저 정보, 쿠키, 세션, 보안 로그</li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">2. 정보 이용 목적</h2>
          <ul class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground">
            <li>회원 식별, 로그인 유지, 계정 보호</li>
            <li>채점 수행, 제출 이력 저장, 랭킹 및 1vs1 기록 계산</li>
            <li>문제, 게시판, 문제집, 프로필 등 커뮤니티 기능 제공</li>
            <li>부정 이용 탐지, 서비스 안정성 확보, 오류 대응</li>
            <li>검색, 추천, 난이도 추정, 자동화된 분류·분석 기능의 품질 개선</li>
            <li>서비스 운영 정책, 공지, 문의 대응</li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">3. 보관 기간</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            개인정보는 회원 탈퇴 또는 수집 목적 달성 시 지체 없이 삭제하거나 식별할 수 없도록 처리합니다. 다만 법령에 따라
            보관이 필요한 경우에는 해당 기간 동안 별도로 보관할 수 있습니다.
          </p>
          <ul class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground">
            <li>제출 기록, 채점 결과, 1vs1 기록은 서비스 이력 보존과 분쟁 대응을 위해 보관될 수 있습니다.</li>
            <li>게시글, 댓글, 문제집, 문제 데이터는 사용자가 직접 삭제하거나 운영 정책에 따라 비공개 또는 삭제될 수 있습니다.</li>
            <li>보안 로그와 접속 기록은 이상 행위 대응 및 운영 안정화를 위해 일정 기간 보관될 수 있습니다.</li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">4. 제3자 제공 및 처리 위탁</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            서비스는 원칙적으로 개인정보를 외부에 판매하지 않습니다. 다만 서비스 제공에 필요한 범위에서 클라우드 인프라,
            저장소, 메일, 보안, 로그 관리 등 업무를 외부 전문 업체에 위탁할 수 있습니다.
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">5. 쿠키와 세션</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            로그인 유지와 보안 강화를 위해 쿠키와 세션 정보를 사용합니다. 이용자는 브라우저 설정을 통해 쿠키 저장을 거부할 수
            있으나, 이 경우 일부 기능 이용이 제한될 수 있습니다.
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">6. 이용자의 권리</h2>
          <ul class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground">
            <li>이용자는 자신의 계정 정보와 프로필 정보를 열람하고 수정할 수 있습니다.</li>
            <li>이용자는 계정 탈퇴를 요청할 수 있으며, 법령 또는 운영상 필요한 일부 정보는 예외적으로 보관될 수 있습니다.</li>
            <li>이용자는 공개 범위가 설정된 콘텐츠의 삭제 또는 비공개 전환을 요청할 수 있습니다.</li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">7. 문의</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            개인정보 보호와 관련한 문의는 서비스 운영 채널 또는 관리자 계정을 통해 접수할 수 있습니다.
          </p>
        </section>
      </div>
    </main>
  </div>
</template>
