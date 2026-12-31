package training

import "testing"

func TestProficiencyIsRoundedWithoutChangingTiers(t *testing.T) {
	if got := roundedPct(12, 14); got != 86 {
		t.Fatalf("12 of 14 = %d%%, want 86%%", got)
	}
	for total := 10; total <= 20; total++ {
		for correct := 0; correct <= total; correct++ {
			window := make([]bool, total)
			for i := range correct {
				window[i] = true
			}
			want := TierBeginning
			switch {
			case correct*100 >= total*80:
				want = TierMastery
			case correct*100 >= total*60:
				want = TierCompetent
			}
			if pct, tier := ComputeProficiency(window); tier != want {
				t.Errorf("%d of %d (%d%%) is %s, want %s", correct, total, pct, tier, want)
			}
		}
	}
}
