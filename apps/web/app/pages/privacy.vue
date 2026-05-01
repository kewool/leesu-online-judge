<script setup lang="ts">
definePageMeta({ titleText: { ko: "개인정보처리방침", en: "Privacy Policy" } });

const updatedAt = "2026년 5월 2일";
const { text } = useLocale();
</script>

<template>
  <div class="bg-background">
    <AppHeader />
    <main class="page-container">
      <div class="mx-auto max-w-4xl space-y-8">
        <div class="space-y-2">
          <h1 class="text-3xl font-bold">
            {{ text("개인정보처리방침", "Privacy Policy") }}
          </h1>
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
            {{ text("1. 수집하는 정보", "1. Information We Collect") }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "서비스는 회원가입, 로그인, 채점, 랭킹, 게시판, 문제집, 그룹, 과제, 연습, 1vs1 매칭, 고객 응대 과정에서 필요한 범위의 정보를 수집합니다.",
                "The service collects information necessary for sign-up, login, judging, ranking, board activity, workbooks, groups, assignments, practices, 1vs1 matching, and support operations.",
              )
            }}
          </p>
          <ul
            class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground"
          >
            <li>
              {{
                text(
                  "계정 정보: 아이디, 닉네임, 이메일, 암호화된 비밀번호",
                  "Account information: ID, nickname, email, and encrypted password",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "프로필 정보: 소개, 프로필 이미지, 공개 프로필 설정값",
                  "Profile information: bio, profile image, and public profile settings",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "서비스 이용 정보: 제출 코드, 채점 결과, 문제 풀이 기록, 투표, 게시글, 댓글, 좋아요, 문제집, 그룹 멤버십, 가입 요청, 초대, 과제·연습 기록, 1vs1 기록",
                  "Service usage information: source code, judging results, solve history, votes, posts, comments, likes, workbooks, group memberships, join requests, invites, assignment and practice records, and 1vs1 records",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "접속 정보: 접속 일시, IP, 브라우저 정보, 쿠키, 세션, 보안 로그, 페이지 조회 및 이벤트 정보",
                  "Access information: access time, IP, browser details, cookies, sessions, security logs, page views, and event data",
                )
              }}
            </li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("2. 정보 이용 목적", "2. How We Use Information") }}
          </h2>
          <ul
            class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground"
          >
            <li>
              {{
                text(
                  "회원 식별, 로그인 유지, 계정 보호",
                  "To identify users, maintain login sessions, and protect accounts",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "채점 수행, 제출 이력 저장, 랭킹 및 1vs1 기록 계산",
                  "To run judging, store submission history, and calculate rankings and 1vs1 records",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "문제, 게시판, 문제집, 그룹, 과제, 연습, 프로필 등 커뮤니티 기능 제공",
                  "To provide community features such as problems, boards, workbooks, groups, assignments, practices, and profiles",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "부정 이용 탐지, 서비스 안정성 확보, 오류 대응",
                  "To detect abuse, maintain service stability, and respond to errors",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "검색, 추천, 난이도 추정, 자동화된 분류·분석 기능의 품질 개선",
                  "To improve search, recommendations, difficulty estimation, and automated classification and analysis features",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "서비스 운영 정책, 공지, 그룹 초대 및 알림 메일 발송, 문의 대응",
                  "To manage service operations, notices, group invites, notification emails, and support requests",
                )
              }}
            </li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("3. 보관 기간", "3. Retention Period") }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "개인정보는 회원 탈퇴 또는 수집 목적 달성 시 지체 없이 삭제하거나 식별할 수 없도록 처리합니다. 다만 법령에 따라 보관이 필요한 경우에는 해당 기간 동안 별도로 보관할 수 있습니다.",
                "Personal information is deleted or de-identified without delay when membership ends or the collection purpose is fulfilled. If retention is required by law, it may be stored separately for the required period.",
              )
            }}
          </p>
          <ul
            class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground"
          >
            <li>
              {{
                text(
                  "제출 기록, 채점 결과, 1vs1 기록은 서비스 이력 보존과 분쟁 대응을 위해 보관될 수 있습니다.",
                  "Submission records, judging results, and 1vs1 records may be retained for service history preservation and dispute response.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "게시글, 댓글, 문제집, 그룹, 과제, 연습, 문제 데이터는 사용자가 직접 삭제하거나 운영 정책에 따라 비공개 또는 삭제될 수 있습니다.",
                  "Posts, comments, workbooks, groups, assignments, practices, and problem data may be deleted by users or hidden or removed according to operational policy.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "보안 로그와 접속 기록은 이상 행위 대응 및 운영 안정화를 위해 일정 기간 보관될 수 있습니다.",
                  "Security logs and access records may be retained for a limited period to respond to abuse and maintain operational stability.",
                )
              }}
            </li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{
              text(
                "4. 제3자 제공 및 처리 위탁",
                "4. Third-Party Sharing and Processing",
              )
            }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "서비스는 원칙적으로 개인정보를 외부에 판매하지 않습니다. 다만 서비스 제공에 필요한 범위에서 클라우드 인프라, 저장소, 메일, 보안, 로그 관리, 웹 분석 등 업무를 외부 전문 업체에 위탁할 수 있습니다.",
                "The service does not sell personal information. However, it may entrust limited processing to specialized providers for cloud infrastructure, storage, mail delivery, security, log management, and web analytics as needed to operate the service.",
              )
            }}
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("5. 쿠키와 세션", "5. Cookies and Sessions") }}
          </h2>
          <p class="text-sm leading-7 text-muted-foreground">
            {{
              text(
                "로그인 유지와 보안 강화를 위해 쿠키와 세션 정보를 사용합니다. 또한 서비스 품질 개선과 이용 통계 분석을 위해 Google Analytics 등 웹 분석 도구가 쿠키 또는 유사 기술을 사용할 수 있습니다. 이용자는 브라우저 설정을 통해 쿠키 저장을 거부할 수 있으나, 이 경우 일부 기능 이용이 제한될 수 있습니다.",
                "Cookies and session data are used to keep users signed in and to strengthen security. Web analytics tools such as Google Analytics may also use cookies or similar technologies to improve service quality and analyze usage statistics. Users may refuse cookie storage through browser settings, but some features may then be limited.",
              )
            }}
          </p>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("6. 이용자의 권리", "6. User Rights") }}
          </h2>
          <ul
            class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground"
          >
            <li>
              {{
                text(
                  "이용자는 자신의 계정 정보와 프로필 정보를 열람하고 수정할 수 있습니다.",
                  "Users may view and edit their account and profile information.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "이용자는 계정 탈퇴를 요청할 수 있으며, 법령 또는 운영상 필요한 일부 정보는 예외적으로 보관될 수 있습니다.",
                  "Users may request account deletion, though some information may be retained where legally or operationally necessary.",
                )
              }}
            </li>
            <li>
              {{
                text(
                  "이용자는 공개 범위가 설정된 콘텐츠의 삭제 또는 비공개 전환을 요청할 수 있습니다.",
                  "Users may request deletion or a visibility change for content that has a public scope setting.",
                )
              }}
            </li>
          </ul>
        </section>

        <section class="space-y-3">
          <h2 class="text-xl font-semibold">
            {{ text("7. 문의", "7. Contact") }}
          </h2>
          <ul
            class="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground"
          >
            <li>
              {{
                text(
                  "개인정보 보호책임자: [removed]",
                  "Privacy officer: [removed]",
                )
              }}
            </li>
            <li>
              {{ text("개인정보 문의:", "Privacy inquiries:") }}
              <a href="mailto:[removed]" class="hover:text-foreground"
                >[removed]</a
              >
            </li>
            <li>
              {{ text("서비스 일반 문의:", "General support:") }}
              <a href="mailto:[removed]" class="hover:text-foreground"
                >[removed]</a
              >
            </li>
            <li>
              {{
                text("상호: [removed]", "Business: [removed]")
              }}
            </li>
            <li>
              {{
                text(
                  "사업자등록번호: [removed]",
                  "Business registration no.: [removed]",
                )
              }}
            </li>
          </ul>
        </section>
      </div>
    </main>
  </div>
</template>
