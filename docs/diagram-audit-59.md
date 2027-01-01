# PlanetLogi question diagram audit · #59

The registry sample covers 208 procedural templates, seeds 1–20, in English and Indonesian. Run `go test ./internal/mathengine -run TestRegistryQuestionDiagrams -v` from `apps/api` for current counts. The checks flag answer fields, explicit answer phrases, hints consisting only of an answer, missing solution steps and selected diagram leaks. They cannot detect every indirect clue.

## Grade 3

Each language produced the same counts. The last column counts curated questions with diagrams for the skill, so repeated skills share that figure. A zero in the procedural column means the question had no diagram before submission. The counts exclude worked solutions. Nine of 33 templates have question diagrams. Six of 31 skills still lack both procedural and curated diagrams. These cover remainders, four-digit addition and subtraction, place value, exact division and simplifying sums. Showing the requested digits, grouped quotient, leftovers or simplified sum would complete the exercise for the learner.

| Skill | Template | With diagram / 20 | Curated with diagram |
|---|---|---:|---:|
| data-bar-chart-compare | `g3_bar_chart_compare` | 20 | 5 |
| data-bar-chart-horizontal | `g3_bar_chart_horizontal` | 20 | 5 |
| data-bar-chart-read | `g3_bar_chart_read` | 20 | 9 |
| data-bar-chart-story | `g3_bar_chart_story` | 20 | 5 |
| frac-add-like | `g3_equiv_fraction` | 0 | 4 |
| frac-add-like | `g3_fraction_add_input` | 0 | 4 |
| frac-compare-unlike | `g3_compare_unlike_frac_mcq` | 0 | 1 |
| frac-simplify | `g3_simplify_fraction` | 0 | 7 |
| frac-sub-related | `g3_sub_related_fractions` | 0 | 4 |
| geo-angle-types | `g3_angle_types_mcq` | 20 | 8 |
| geo-area-perimeter-rect | `g3_area_perimeter_rect` | 20 | 9 |
| geo-area-perimeter-rect | `g3_perimeter_square` | 0 | 9 |
| geo-area-square | `g3_area_square` | 20 | 6 |
| geo-parallel-perp | `g3_parallel_perp_mcq` | 0 | 5 |
| geo-perimeter-from-area | `g3_perimeter_from_area` | 0 | 7 |
| hots-fence-posts-g3 | `g3_hots_draw_diagram` | 0 | 5 |
| hots-simplify-sum-g3 | `g3_hots_simplify` | 0 | 0 |
| measure-elapsed-hours | `g3_elapsed_hours_mins` | 0 | 7 |
| measure-km-m | `g3_km_to_m` | 0 | 2 |
| measure-l-ml | `g3_litres_ml_convert` | 0 | 1 |
| measure-mass-kg-g | `g3_mass_kg_g` | 0 | 1 |
| measure-money-total-g3 | `g3_money_add_sub` | 20 | 0 |
| num-add-4digit | `g3_add_sub_4digit` | 0 | 0 |
| num-div-3x1 | `g3_div_exact_3x1` | 0 | 0 |
| num-div-remainder | `g3_div_with_remainder` | 0 | 0 |
| num-identify-multiples | `g3_multiple_mcq` | 0 | 1 |
| num-mul-3x1 | `g3_mul_3x1` | 0 | 1 |
| num-mul-6-7-8-9 | `g3_mul_6_to_9` | 0 | 1 |
| num-place-value-10000 | `g3_place_value_10000` | 0 | 0 |
| num-round-100 | `g3_round_nearest_100` | 0 | 3 |
| num-sub-4digit | `g3_sub_4digit` | 0 | 0 |
| wp-sum-difference | `g3_hots_sum_diff` | 0 | 3 |
| wp-two-step-mul-div | `g3_two_step_mul_div` | 20 | 0 |

The two-step problem shows the original crates and contents. Drawing the final equal shares would expose the per-team count. The money model shows both prices and leaves the total unknown. Each went from 0 to 20 diagrams per language.

For perimeter from area, a labeled side would supply the intermediate result. For fence posts, drawing every post would allow direct counting. A completed sum model or converted scale would similarly supply a result in arithmetic and unit conversion. Text-only questions remain appropriate where the student must construct the model. Grade 1 place-value decomposition shows rods and cubes only after grading because the rod and cube counts are the two requested inputs.

## Curated review

Across the 1,573-item pack, skill-code searches gave these overlapping groups.

| Skill-code fragment | Items | With diagram |
|---|---:|---:|
| frac | 179 | 53 |
| time or clock | 32 | 18 |
| compar | 60 | 23 |
| geo | 249 | 177 |

The review checked diagram references in both stems and sampled visual parameters. G3-124 uses a given fraction as the comparison reference. G2-179 describes hand motion in words. G4-193 asks students to inspect letter options. These questions can use the supplied information without adding a picture of the answer. G4-183 needed clearer separation of the step and height labels.

Fifteen bar models had a hidden width equal to the numeric answer, including G2-073 where the given bar is essential. Practice uses illustrative lengths for hidden answers and preserves the proportions of given bars. Counting exercises expose individually labeled objects, and equal groups omit their computed total. The accessible label leaves unknowns unanswered. Reviewed content and the bilingual sign-off queue in #98 are unchanged.

Some widths encode intermediate quantities. For example, G2-070 must hide both fish counts and G6-026 must hide both prices. The practice bank uses illustrative lengths for these questions and retains the exact model for review. When changing a bar model, check `questionBarProportions` in `apps/api/internal/practicebank/bank.go` against the new row order. Preserve ratios stated in the question, such as the two-to-one relationship in G6-029. Run `go test ./internal/practicebank` from `apps/api` to check the curated examples.

For part-whole questions such as G2-073, the API sends the known share and marks the missing part with `remainingShare`. The renderer fills the unused width of the `whole` bar. G2-076 splits that space equally. Neither question sends a solved width for the unknown. Models with unequal unknowns such as G2-070 retain schematic lengths that add up to the whole. Deploy the updated renderer before the API.

When the total is unknown and the question gives the proportions, the API marks the total with `whole: true` and leaves its value as `?`. G6-078 and G6-223 use shares of two fifths and three fifths. G6-228 uses three sevenths and four sevenths. A student can calculate the total from the givens, but the question payload contains no solved length for the total. Test these models for accurate proportions and the absence of an explicit total, rather than distorting a given ratio.
