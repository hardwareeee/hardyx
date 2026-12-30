import { unseenCommits } from "../src/services/releases";

test("the changelog stops at the last announced commit", () => {
  const commits = ["new", "recent", "seen", "old"].map(sha => ({ sha }));
  expect(unseenCommits(commits, "seen")).toEqual([commits[1], commits[0]]);
  expect(unseenCommits(commits, "new")).toEqual([]);
  expect(unseenCommits(commits, "outside")).toEqual([...commits].reverse());
});
