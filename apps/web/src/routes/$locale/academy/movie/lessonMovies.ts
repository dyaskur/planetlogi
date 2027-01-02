export const MOVIE_LESSONS = ["g1-mm-l1", "g1-mm-l2", "g1-mm-l3", "g1-n10-l1", "g1-n10-l2", "g1-n10-l3", "g1-n10-l4", "g1-n10-l5", "g1-n10-l6", "g1-n10-l7", "g1-sh-l1", "g1-sh-l2", "g1-sh-l3", "g1-sh-l4", "g1-sp-l1", "g1-sp-l2", "g1-sp-l3", "g1-sp-l4", "g1-sp-l5", "g1-tg-l1", "g1-tg-l2", "g1-tg-l3", "g1-tg-l4", "g1-tg-l5", "g1-tg-l6", "g1-tg-l7", "g1-wn-l1", "g1-wn-l2", "g1-wn-l3", "g1-wn-l4", "g1-wn-l5", "g1-wn-l6", "g1-wn-l7", "g2-bm-l1", "g2-tm-l1", "g3-ap-l1", "g3-md-l1", "g4-dec-l1", "g4-fm-l1", "g5-rv-l1"] as const;
export type MovieLesson = (typeof MOVIE_LESSONS)[number];

export const isMovieLesson = (code: string): code is MovieLesson =>
  (MOVIE_LESSONS as readonly string[]).includes(code);
