import Smiley from '../ui/Smiley';
import type { Team } from '../../stores/team';

// THE CHARACTERS ARE GONE; THE SMILEY TAKES THEIR PLACE (owner, 2026-11-30: "Remove the team mascot characters. The smiley
// replaces them wherever a face is needed"). Every place that drew Team Cookie's or Team Brownie's character now draws the
// brand smiley, told apart by colour: Team Cookie a yellow face with purple features, Team Brownie a purple face with
// yellow features. Only the ART changed — every behaviour around it (the team score, the corner menu, the greeting) is
// untouched until the owner decides on it. `pose`, `animated` and `animationDelay` are accepted and ignored, so no call
// site had to change.
export type TeamMascotProps = {
  team: Team;
  title?: string;
  className?: string;
  pose?: string;
  animated?: boolean;
  animationDelay?: string;
};

export default function TeamMascot({ team, title, className = 'h-16 w-16' }: TeamMascotProps) {
  const cookie = team === 'cookie';
  return (
    <Smiley
      data-team-face={team}
      face={cookie ? '#FFD400' : '#471E87'}
      features={cookie ? '#471E87' : '#FFD400'}
      className={className}
      {...(title ? { role: 'img', 'aria-label': title, 'aria-hidden': undefined } : {})}
    />
  );
}
