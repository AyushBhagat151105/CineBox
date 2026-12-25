import { expect, test } from "bun:test";
import {
  cleanPlainText,
  guessFromPath,
  parseShareRefDetails,
  pickExactCinemetaMatch,
} from "./src/shareView";

test("parses AniList, episode, and provider slug share references", () => {
  const anime = parseShareRefDetails("zorotv.100745.2.52.703c7dac06ef1b8ec19a3b8d");
  expect(anime).toMatchObject({
    provider: "zorotv",
    anilistId: 100745,
    season: 2,
    episode: 52,
    deepLink: "cinebox://share?ref=zorotv.100745.2.52.703c7dac06ef1b8ec19a3b8d",
  });

  const slug = btoa("/series/harry-potter-2026-hindi-multi-audio-1080p/").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const series = parseShareRefDetails(`fourkhdhub.${slug}`);
  expect(series).toMatchObject({
    provider: "fourkhdhub",
    guessTitle: "Harry Potter",
    guessYear: "2026",
    guessType: "series",
  });

  expect(parseShareRefDetails("javascript:alert(1)")).toBeNull();
  expect(parseShareRefDetails("zorotv.100745&next=evil")).toBeNull();
});

test("guesses clean title and type from movie and series slugs", () => {
  expect(guessFromPath("/movies/dune-part-two-2024-imax-4k-hindi/")).toEqual({
    title: "Dune Part Two",
    year: "2024",
    type: "movie",
  });
  expect(guessFromPath("/panchayat-season-4-hindi-web-dl/")).toEqual({
    title: "Panchayat",
    year: undefined,
    type: "series",
  });
});

test("picks exact Cinemeta match and rejects spin-offs or wrong years", () => {
  const metas = [
    { imdb_id: "tt32374361", name: "Harry Potter: Wizards of Baking", releaseInfo: "2024", poster: "https://example.com/a.jpg" },
    { imdb_id: "tt13918446", name: "Harry Potter", releaseInfo: "2026", poster: "https://example.com/b.jpg" },
  ];
  expect(pickExactCinemetaMatch(metas, "Harry Potter", "2026")?.imdb_id).toBe("tt13918446");
  expect(pickExactCinemetaMatch(metas, "Harry Potter", "2001")).toBeNull();
  expect(pickExactCinemetaMatch(metas, "Unknown Title")).toBeNull();
  expect(cleanPlainText("<p>Hello <b>world</b></p>", 50)).toBe("Hello world");
});
