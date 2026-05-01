<script setup lang="ts">
definePageMeta({ titleText: { ko: "이용약관", en: "Terms" } });

const updatedAt = "2026년 5월 2일";
const { text } = useLocale();
</script>

<template>
  <div class="bg-background">
    <AppHeader />
    <main class="page-container">
      <div class="mx-auto max-w-4xl space-y-8">
        <div class="space-y-2">
          <h1 class="text-3xl font-bold">{{ text("이용약관", "Terms") }}</h1>
          <p class="text-sm text-muted-foreground">
            {{
              text("최종 개정일 {date}", "Last updated {date}", {
                date: updatedAt,
              })
            }}
          </p>
        </div>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("1. 목적", "1. Purpose") }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "이 약관은 Leesu Online Judge가 제공하는 온라인 저지, 커뮤니티, 문제집, 그룹, 과제, 연습, 랭킹, 1vs1 및 관련 부가 서비스의 이용 조건과 권리, 의무를 정하는 것을 목적으로 합니다.",
                "These Terms govern the conditions, rights, and responsibilities related to the online judge, community, workbook, groups, assignments, practices, ranking, 1vs1, and related services provided by Leesu Online Judge.",
              )
            }}
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("2. 계정과 이용 제한", "2. Accounts and Restrictions") }}
          </h2>
          <ul
            class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground"
          >
            <li>
              {{
                text(
                  "이용자는 정확한 정보로 계정을 만들어야 하며, 계정 보안은 본인이 관리해야 합니다.",
                  "Users must create accounts with accurate information and are responsible for account security.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "타인의 계정을 도용하거나 계정을 오용하는 행위, 서비스 운영을 방해하는 행위는 금지됩니다.",
                  "Impersonation, account misuse, and interference with service operation are prohibited.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "운영상 필요하거나 혼동, 사칭, 분쟁, 권리 침해 우려가 있는 경우 서비스는 아이디, 닉네임, 표시 이름의 변경을 요구하거나 직접 조정할 수 있습니다.",
                  "When operationally necessary or where confusion, impersonation, disputes, or rights concerns arise, the service may require changes to IDs, nicknames, or display names, or may adjust them directly.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "서비스는 추후 외부 계정 인증이나 동일성 확인 절차를 통해 특정 아이디 또는 닉네임의 소유 관계를 재판단할 수 있으며, 그 결과에 따라 계정 식별자 변경 조치를 취할 수 있습니다.",
                  "The service may later reassess ownership of certain IDs or nicknames through external account verification or identity confirmation procedures, and may change account identifiers based on that determination.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "운영자는 부정 제출, 비인가 권한 남용, 커뮤니티 질서 위반 행위에 대하여 이용을 제한할 수 있습니다.",
                  "The service may restrict use for abuse, unfair submissions, misuse of privileges, or disruption of community order.",
                )
              }}
            </li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("3. 이용자 콘텐츠", "3. User Content") }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "이용자가 업로드하거나 작성하는 코드, 문제, 해설, 게시글, 댓글, 문제집, 그룹, 과제, 연습, 프로필 소개, 이미지 등은 이용자에게 책임이 있으며 공개 범위와 그룹 권한 설정에 따라 다른 이용자에게 노출될 수 있습니다.",
                "Users are responsible for the code, problems, editorials, posts, comments, workbooks, groups, assignments, practices, profile descriptions, images, and other content they upload or create. Depending on visibility and group permission settings, this content may be shown to other users.",
              )
            }}
          </p>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "서비스 내 문제에 대한 정답 코드, 해설, 핵심 풀이 아이디어 또는 이에 준하는 해결 정보를 운영자가 허용한 범위를 제외하고 외부 사이트, 커뮤니티, 저장소, 메신저, SNS 등에 공유하거나 배포하는 행위는 금지됩니다.",
                "Unless explicitly permitted by the service, users must not share or distribute accepted code, editorials, core solution ideas, or equivalent solving information for problems on external sites, communities, repositories, messengers, or social platforms.",
              )
            }}
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("4. 콘텐츠 사용 범위", "4. Content Use") }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "이용자는 서비스에 콘텐츠를 업로드함으로써 서비스 제공과 운영에 필요한 범위에서 해당 콘텐츠를 저장, 복제, 변환, 표시, 전송, 분석할 수 있는 비독점적 이용 권한을 서비스에 부여합니다.",
                "By uploading content, users grant the service a non-exclusive right to store, copy, transform, display, transmit, and analyze that content to the extent necessary for providing and operating the service.",
              )
            }}
          </p>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "이 권한에는 채점, 검색, 중복 확인, 추천, 난이도 추정, 품질 측정, 부정행위 탐지, 운영 통계 작성, 자동화된 분류 및 분석 기능 개선, 그리고 이에 관련된 기능의 개발과 검증이 포함됩니다. 비공개 콘텐츠는 별도 공개 없이 내부 운영 목적에 한해 처리됩니다.",
                "This includes judging, search, duplicate checks, recommendations, difficulty estimation, quality measurement, abuse detection, operational statistics, improvement of automated classification and analysis features, and the development and validation of related functionality. Private content is processed only for internal operational purposes and is not publicly disclosed.",
              )
            }}
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{
              text(
                "5. 광고와 제휴 표시",
                "5. Advertising and Sponsored Placements",
              )
            }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "서비스는 운영을 위해 화면 일부에 광고, 후원, 제휴 또는 프로모션 배너를 표시할 수 있습니다. 서비스는 광고 내용이나 외부 페이지의 거래, 정보, 피해에 대하여 직접 책임지지 않습니다.",
                "The service may display advertisements, sponsorships, partnership placements, or promotional banners in parts of the interface. The service is not directly responsible for transactions, information, or damages arising from external pages or advertisements.",
              )
            }}
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("6. 서비스 변경", "6. Service Changes") }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "서비스는 기능, 화면, 정책, 점수 계산식, 랭킹 기준, 채점 방식, 그룹 운영 기능, 1vs1 규칙을 변경할 수 있으며 중요한 변경은 공지사항 또는 서비스 화면을 통해 안내합니다.",
                "The service may change features, UI, policies, scoring formulas, ranking rules, judging methods, group operation features, and 1vs1 rules. Material changes will be announced through notices or service pages.",
              )
            }}
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("7. 면책", "7. Disclaimer") }}
          </h2>
          <ul
            class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground"
          >
            <li>
              {{
                text(
                  "서비스는 천재지변, 장애, 외부 침해, 불가항력으로 인한 중단에 대해 책임을 지지 않습니다.",
                  "The service is not liable for interruptions caused by disasters, outages, external attacks, or force majeure.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "이용자 간 분쟁, 외부 링크 또는 제3자 정보로 발생한 피해는 해당 당사자가 우선 해결해야 합니다.",
                  "Disputes between users and damages arising from external links or third-party information should be resolved primarily by the parties involved.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "채점 결과와 랭킹은 운영 정책에 따라 조정될 수 있으며 서비스는 명백한 오류를 수정할 수 있습니다.",
                  "Judging results and rankings may be adjusted under operational policy, and the service may correct obvious errors.",
                )
              }}
            </li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{
              text("8. 서비스 제공자 정보", "8. Service Provider Information")
            }}
          </h2>
          <ul
            class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground"
          >
            <li>
              {{
                text("상호: [removed]", "Business: [removed]")
              }}
            </li>
            <li>
              {{ text("대표자: [removed]", "Representative: [removed]") }}
            </li>
            <li>
              {{
                text(
                  "사업자등록번호: [removed]",
                  "Business registration no.: [removed]",
                )
              }}
            </li>
            <li>
              {{ text("서비스 문의:", "Service support:") }}
              <a href="mailto:[removed]" class="hover:text-foreground"
                >[removed]</a
              >
            </li>
            <li>
              {{ text("개인정보 문의:", "Privacy inquiries:") }}
              <a href="mailto:[removed]" class="hover:text-foreground"
                >[removed]</a
              >
            </li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("9. 효력과 적용", "9. Effect and Application") }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "본 약관은 서비스에 게시된 시점부터 효력이 발생합니다. 이용자가 계속 서비스를 사용하면 변경 약관에 동의한 것으로 봅니다.",
                "These Terms take effect when posted on the service. Continued use of the service constitutes acceptance of revised Terms.",
              )
            }}
          </p>
        </section>
      </div>
    </main>
  </div>
</template>
