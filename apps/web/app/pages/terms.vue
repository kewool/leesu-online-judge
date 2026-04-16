<script setup lang="ts">
definePageMeta({ title: '이용약관' })

const updatedAt = '2026년 4월 16일'
</script>

<template>
  <div class="bg-background">
    <AppHeader />
    <main class="page-container">
      <div class="mx-auto max-w-4xl space-y-8">
        <div class="space-y-2">
          <h1 class="text-3xl font-bold">이용약관</h1>
          <p class="text-sm text-muted-foreground">최종 개정일 {{ updatedAt }}</p>
        </div>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">1. 목적</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            이 약관은 AlgoHub가 제공하는 온라인 저지, 커뮤니티, 문제집, 랭킹, 1vs1 및 관련 부가 서비스의 이용 조건과 권리,
            의무를 정하는 것을 목적으로 합니다.
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">2. 계정과 이용 제한</h2>
          <ul class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground">
            <li>이용자는 정확한 정보로 계정을 만들어야 하며, 계정 보안은 본인이 관리해야 합니다.</li>
            <li>타인의 계정을 도용하거나 서비스 운영을 방해하는 행위는 금지됩니다.</li>
            <li>운영자는 부정 제출, 어뷰징, 권한 오남용, 커뮤니티 질서 훼손 행위에 대해 이용 제한을 할 수 있습니다.</li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">3. 이용자 콘텐츠</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            이용자가 업로드하거나 작성하는 코드, 문제, 해설, 게시글, 댓글, 문제집, 프로필 소개, 이미지 등은 이용자에게 책임이
            있으며, 공개 범위에 따라 다른 이용자에게 노출될 수 있습니다.
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">4. 콘텐츠 활용 범위</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            이용자는 서비스에 콘텐츠를 업로드함으로써, 서비스 제공과 운영에 필요한 범위에서 해당 콘텐츠를 저장, 복제, 변환,
            표시, 전송, 분석할 수 있는 비독점적 이용 권한을 서비스에 부여합니다.
          </p>
          <p class="text-sm leading-7 text-muted-foreground">
            이 권한은 채점, 검색, 중복 확인, 추천, 난이도 추정, 품질 측정, 부정행위 탐지, 운영 통계 작성, 자동화된 분류·분석
            기능 개선, 그리고 이와 관련된 기능의 개발·학습·검증을 포함합니다. 비공개 콘텐츠는 외부 공개 없이 내부 운영 목적에
            한해 처리됩니다.
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">5. 광고와 제휴 표시</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            서비스는 운영을 위해 화면 일부에 광고, 후원, 제휴 또는 프로모션 배너를 표시할 수 있습니다. 서비스는 광고 내용이나
            외부 페이지의 거래, 정보, 손해에 대해 직접 책임지지 않습니다.
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">6. 서비스 변경</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            서비스는 기능, 화면, 정책, 점수 산식, 랭킹 기준, 채점 방식, 1vs1 규칙을 변경할 수 있으며, 중요한 변경은 공지사항
            또는 서비스 화면을 통해 안내합니다.
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">7. 면책</h2>
          <ul class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground">
            <li>서비스는 천재지변, 장애, 외부 침해, 불가항력으로 인한 중단에 대해 책임을 지지 않습니다.</li>
            <li>이용자 간 분쟁, 외부 링크, 제3자 제공 정보로 발생한 손해는 해당 당사자가 우선 해결해야 합니다.</li>
            <li>채점 결과와 랭킹은 운영 정책에 따라 조정될 수 있으며, 서비스는 명백한 오류를 수정할 수 있습니다.</li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">8. 효력과 적용</h2>
          <p class="text-sm leading-7 text-muted-foreground">
            본 약관은 서비스에 게시된 시점부터 효력이 발생합니다. 이용자가 계속 서비스를 사용하면 변경 약관에 동의한 것으로 봅니다.
          </p>
        </section>
      </div>
    </main>
  </div>
</template>
