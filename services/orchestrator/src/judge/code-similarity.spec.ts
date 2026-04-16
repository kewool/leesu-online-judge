import {
  buildSubmissionSimilarityProfile,
  compareSubmissionSimilarityProfiles,
  isSubmissionSimilaritySuspicious,
  shouldAnalyzeSubmissionSimilarity,
} from './code-similarity';
import { SubmissionVerdict } from '@prisma/client';

describe('code similarity', () => {
  it('analyzes only accepted submissions on gold-or-harder problems', () => {
    expect(
      shouldAnalyzeSubmissionSimilarity({
        difficulty: 10,
        verdict: SubmissionVerdict.ACCEPTED,
      }),
    ).toBe(true);

    expect(
      shouldAnalyzeSubmissionSimilarity({
        difficulty: 9,
        verdict: SubmissionVerdict.ACCEPTED,
      }),
    ).toBe(false);

    expect(
      shouldAnalyzeSubmissionSimilarity({
        difficulty: 10,
        verdict: SubmissionVerdict.WRONG_ANSWER,
      }),
    ).toBe(false);
  });

  it('flags strongly similar renamed solutions', () => {
    const left = buildSubmissionSimilarityProfile(
      `
      #include <bits/stdc++.h>
      using namespace std;

      int main() {
        ios::sync_with_stdio(false);
        cin.tie(nullptr);
        int n;
        cin >> n;
        vector<int> values(n);
        for (int i = 0; i < n; ++i) {
          cin >> values[i];
        }
        long long answer = 0;
        sort(values.begin(), values.end());
        for (int i = 0; i < n; ++i) {
          answer += 1LL * values[i] * (i + 1);
        }
        cout << answer << '\\n';
      }
      `,
      'cpp17',
    );
    const right = buildSubmissionSimilarityProfile(
      `
      #include <bits/stdc++.h>
      using namespace std;

      int main() {
        ios::sync_with_stdio(false);
        cin.tie(nullptr);
        int size;
        cin >> size;
        vector<int> arr(size);
        for (int idx = 0; idx < size; ++idx) {
          cin >> arr[idx];
        }
        long long total = 0;
        sort(arr.begin(), arr.end());
        for (int idx = 0; idx < size; ++idx) {
          total += 1LL * arr[idx] * (idx + 1);
        }
        cout << total << '\\n';
      }
      `,
      'cpp17',
    );

    expect(left).not.toBeNull();
    expect(right).not.toBeNull();

    const match = compareSubmissionSimilarityProfiles(left!, right!);
    expect(isSubmissionSimilaritySuspicious(left!, right!, match)).toBe(true);
  });

  it('does not flag structurally different solutions', () => {
    const left = buildSubmissionSimilarityProfile(
      `
      import sys

      def main():
          data = list(map(int, sys.stdin.readline().split()))
          n = data[0]
          total = 0
          for value in data[1:]:
              total += value
          print(total + n)

      main()
      `,
      'python3',
    );
    const right = buildSubmissionSimilarityProfile(
      `
      import heapq
      import sys

      def solve():
          n, m = map(int, sys.stdin.readline().split())
          graph = [[] for _ in range(n + 1)]
          for _ in range(m):
              a, b, cost = map(int, sys.stdin.readline().split())
              graph[a].append((cost, b))
          distance = [10 ** 18] * (n + 1)
          pq = [(0, 1)]
          distance[1] = 0
          while pq:
              current_cost, node = heapq.heappop(pq)
              if current_cost != distance[node]:
                  continue
              for next_cost, next_node in graph[node]:
                  merged = current_cost + next_cost
                  if merged < distance[next_node]:
                      distance[next_node] = merged
                      heapq.heappush(pq, (merged, next_node))
          print(distance[n])

      solve()
      `,
      'python3',
    );

    expect(left).not.toBeNull();
    expect(right).not.toBeNull();

    const match = compareSubmissionSimilarityProfiles(left!, right!);
    expect(isSubmissionSimilaritySuspicious(left!, right!, match)).toBe(false);
  });
});
