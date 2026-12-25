export function SportsBgAnimation() {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none" aria-hidden="true">
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        fill="none"
      >
        <defs>
          <linearGradient id="sportPulseWarm" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF5A36" stopOpacity="0" />
            <stop offset="50%" stopColor="#FF5A36" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#FF5A36" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="sportPulseCool" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#120E33" stopOpacity="0" />
            <stop offset="50%" stopColor="#120E33" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#120E33" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Subtle architectural sports field & court base lines */}
        <g stroke="#0F172A" strokeOpacity="0.06" strokeWidth="1.25">
          {/* Running track sweeping outer oval */}
          <rect x="60" y="70" width="1320" height="760" rx="380" />
          <rect x="105" y="115" width="1230" height="670" rx="335" />

          {/* Pitch halfway line & center circle */}
          <line x1="720" y1="0" x2="720" y2="900" />
          <circle cx="720" cy="450" r="145" />
          <circle cx="720" cy="450" r="6" fill="#0F172A" fillOpacity="0.08" />

          {/* Left basketball / court arc & key */}
          <path d="M 0 210 H 190 A 240 240 0 0 1 190 690 H 0" />
          <rect x="0" y="340" width="180" height="220" />
          <circle cx="180" cy="450" r="62" strokeDasharray="6 6" />

          {/* Right basketball / court arc & key */}
          <path d="M 1440 210 H 1250 A 240 240 0 0 0 1250 690 H 1440" />
          <rect x="1260" y="340" width="180" height="220" />
          <circle cx="1260" cy="450" r="62" strokeDasharray="6 6" />

          {/* Tennis / badminton diagonal play trajectories */}
          <path d="M 140 780 Q 520 410 1320 120" strokeDasharray="4 8" />
          <path d="M 120 150 Q 720 520 1340 760" strokeDasharray="4 8" />
        </g>

        {/* Animated traveling line pulses */}
        <g strokeLinecap="round">
          {/* Track runner pulse */}
          <rect
            x="60"
            y="70"
            width="1320"
            height="760"
            rx="380"
            stroke="url(#sportPulseWarm)"
            strokeWidth="2"
            strokeDasharray="180 3400"
            className="cluberp-track-flow"
          />
          {/* Inner track counter-pulse */}
          <rect
            x="105"
            y="115"
            width="1230"
            height="670"
            rx="335"
            stroke="url(#sportPulseCool)"
            strokeWidth="1.75"
            strokeDasharray="150 3000"
            className="cluberp-track-flow-reverse"
          />
          {/* Diagonal rally arc 1 */}
          <path
            d="M 140 780 Q 520 410 1320 120"
            stroke="url(#sportPulseWarm)"
            strokeWidth="2"
            strokeDasharray="140 1600"
            className="cluberp-rally-1"
          />
          {/* Diagonal rally arc 2 */}
          <path
            d="M 120 150 Q 720 520 1340 760"
            stroke="url(#sportPulseCool)"
            strokeWidth="2"
            strokeDasharray="140 1600"
            className="cluberp-rally-2"
          />
          {/* Left court arc pulse */}
          <path
            d="M 0 210 H 190 A 240 240 0 0 1 190 690 H 0"
            stroke="url(#sportPulseWarm)"
            strokeWidth="1.8"
            strokeDasharray="110 1200"
            className="cluberp-arc-pulse"
          />
          {/* Right court arc pulse */}
          <path
            d="M 1440 210 H 1250 A 240 240 0 0 0 1250 690 H 1440"
            stroke="url(#sportPulseCool)"
            strokeWidth="1.8"
            strokeDasharray="110 1200"
            className="cluberp-arc-pulse-delay"
          />
        </g>

        {/* Expanding concentric line ripples at court & pitch focal points */}
        <g>
          {/* Left court ripple */}
          <circle cx="180" cy="450" r="24" stroke="#FF5A36" strokeWidth="1.5" className="cluberp-ripple" />
          <circle cx="180" cy="450" r="24" stroke="#FF5A36" strokeWidth="1.2" className="cluberp-ripple cluberp-ripple-d1" />

          {/* Right court ripple */}
          <circle cx="1260" cy="450" r="24" stroke="#120E33" strokeWidth="1.5" className="cluberp-ripple cluberp-ripple-d2" />
          <circle cx="1260" cy="450" r="24" stroke="#120E33" strokeWidth="1.2" className="cluberp-ripple cluberp-ripple-d3" />

          {/* Top-left corner ripple */}
          <circle cx="290" cy="150" r="18" stroke="#120E33" strokeWidth="1.25" className="cluberp-ripple cluberp-ripple-d1" />

          {/* Bottom-right corner ripple */}
          <circle cx="1150" cy="750" r="18" stroke="#FF5A36" strokeWidth="1.25" className="cluberp-ripple cluberp-ripple-d2" />
        </g>
      </svg>

      {/* Scene 1 (0–50%): run cycle → dive try → celebrate */}
      <div className="cluberp-scene hidden absolute bottom-[5%] left-[1%] w-[min(22vw,320px)]">
        <div className="cluberp-rugby-run absolute inset-x-0 bottom-0">
          <div className="cluberp-stride relative">
            <span className="cluberp-trail absolute left-[-14%] top-[36%] h-[3px] w-[26%] rounded-full bg-[#FF5A36]/40" />
            <span className="cluberp-trail cluberp-trail-d1 absolute left-[-22%] top-[50%] h-[2px] w-[32%] rounded-full bg-[#120E33]/20" />
            <span className="cluberp-trail cluberp-trail-d2 absolute left-[-10%] top-[64%] h-[2px] w-[22%] rounded-full bg-[#FF5A36]/30" />
            <img src="/sports/rugby-run.png" alt="" draggable={false} className="cluberp-frame-a relative w-full select-none" />
            <img src="/sports/rugby-run2.png" alt="" draggable={false} className="cluberp-frame-b absolute inset-0 w-full select-none" />
          </div>
        </div>
        <div className="cluberp-rugby-try absolute bottom-0 left-[55%] w-full">
          <img src="/sports/rugby-try.png" alt="" draggable={false} className="relative w-full select-none" />
          <span className="cluberp-touchdown absolute left-[72%] top-[70%] h-10 w-24 rounded-[50%] border-2 border-[#FF5A36]/50" />
          <span className="cluberp-touchdown cluberp-touchdown-d1 absolute left-[72%] top-[70%] h-10 w-24 rounded-[50%] border border-[#FF5A36]/35" />
        </div>
        <div className="cluberp-rugby-celebrate absolute bottom-0 left-[70%] w-full">
          <img src="/sports/rugby-celebrate.png" alt="" draggable={false} className="relative w-full select-none" />
        </div>
        <span className="cluberp-try-label absolute bottom-[88%] left-[110%] text-2xl font-black italic tracking-tight text-[#FF5A36]/80">
          TRY!
        </span>
        <div className="invisible w-full">
          <img src="/sports/rugby-run.png" alt="" className="w-full" />
        </div>
      </div>

      {/* Scene 2 (50–100%): stance → backlift → drive → celebrate */}
      <div className="cluberp-scene hidden absolute right-[1%] top-[8%] w-[min(22vw,320px)]">
        <img src="/sports/cricket-stance.png" alt="" draggable={false} className="cluberp-cricket-stance relative w-full select-none" />
        <img src="/sports/cricket-backlift.png" alt="" draggable={false} className="cluberp-cricket-backlift absolute inset-0 w-full select-none" />
        <img src="/sports/cricket-drive.png" alt="" draggable={false} className="cluberp-cricket-drive absolute inset-0 w-full select-none" />
        <img src="/sports/cricket-celebrate.png" alt="" draggable={false} className="cluberp-cricket-celebrate absolute inset-0 w-full select-none" />
        <span className="cluberp-ball-in absolute left-[30%] top-[76%] h-3 w-3 rounded-full bg-[#FF5A36]/80" />
        <span className="cluberp-bat-impact absolute left-[27%] top-[73%] h-6 w-6 rounded-full border-2 border-[#FF5A36]/60" />
        <span className="cluberp-ball-out absolute left-[30%] top-[76%] h-3 w-3 rounded-full bg-[#FF5A36]/80 shadow-[0_0_0_4px_rgb(255_90_54/0.12)]" />
        <span className="cluberp-four-label absolute left-[-10%] top-[30%] text-2xl font-black italic tracking-tight text-[#FF5A36]/80">
          FOUR!
        </span>
      </div>

      <style>{`
        .cluberp-track-flow {
          animation: cluberpDashForward 18s linear infinite;
        }
        .cluberp-track-flow-reverse {
          animation: cluberpDashReverse 22s linear infinite;
        }
        .cluberp-rally-1 {
          animation: cluberpDashRally 9s ease-in-out infinite;
        }
        .cluberp-rally-2 {
          animation: cluberpDashRally 11s ease-in-out infinite reverse;
        }
        .cluberp-arc-pulse {
          animation: cluberpDashArc 8s linear infinite;
        }
        .cluberp-arc-pulse-delay {
          animation: cluberpDashArc 8s linear infinite 4s;
        }
        .cluberp-ripple {
          transform-box: fill-box;
          transform-origin: center;
          opacity: 0;
          animation: cluberpLineRipple 5.5s cubic-bezier(0.16, 1, 0.3, 1) infinite;
        }
        .cluberp-ripple-d1 { animation-delay: 1.4s; }
        .cluberp-ripple-d2 { animation-delay: 2.75s; }
        .cluberp-ripple-d3 { animation-delay: 4.1s; }

        .cluberp-scene { --scene: 18s; }
        .cluberp-scene img { opacity: 0.2; }

        .cluberp-rugby-run { opacity: 0; animation: cluberpRunPath var(--scene) linear infinite; }
        .cluberp-stride { animation: cluberpStride 0.36s ease-in-out infinite; }
        .cluberp-frame-a { animation: cluberpFrameA 0.36s steps(1, end) infinite; }
        .cluberp-frame-b { animation: cluberpFrameB 0.36s steps(1, end) infinite; }
        .cluberp-trail { animation: cluberpTrail 0.36s ease-in-out infinite; }
        .cluberp-trail-d1 { animation-delay: 0.12s; }
        .cluberp-trail-d2 { animation-delay: 0.24s; }
        .cluberp-rugby-try { opacity: 0; animation: cluberpTryDive var(--scene) ease-out infinite; }
        .cluberp-touchdown { opacity: 0; animation: cluberpTouchdown var(--scene) ease-out infinite; }
        .cluberp-touchdown-d1 { animation-delay: 0.3s; }
        .cluberp-rugby-celebrate { opacity: 0; animation: cluberpRugbyCelebrate var(--scene) ease-out infinite; }
        .cluberp-try-label { opacity: 0; animation: cluberpTryLabel var(--scene) ease-out infinite; }

        .cluberp-cricket-stance { opacity: 0; animation: cluberpStance var(--scene) ease-in-out infinite; }
        .cluberp-cricket-backlift { opacity: 0; animation: cluberpBacklift var(--scene) ease-in-out infinite; }
        .cluberp-cricket-drive { opacity: 0; animation: cluberpDrive var(--scene) ease-in-out infinite; }
        .cluberp-cricket-celebrate { opacity: 0; animation: cluberpCricketCelebrate var(--scene) ease-out infinite; }
        .cluberp-ball-in { opacity: 0; animation: cluberpBallIn var(--scene) linear infinite; }
        .cluberp-bat-impact { opacity: 0; animation: cluberpBatImpact var(--scene) ease-out infinite; }
        .cluberp-ball-out { opacity: 0; animation: cluberpBallOut var(--scene) cubic-bezier(0.15, 0.7, 0.3, 1) infinite; }
        .cluberp-four-label { opacity: 0; animation: cluberpFourLabel var(--scene) ease-out infinite; }

        /* Rugby: 0–50% of the loop */
        @keyframes cluberpRunPath {
          0% { opacity: 0; transform: translateX(-70%); }
          3% { opacity: 1; }
          24% { opacity: 1; transform: translateX(45%); }
          26%, 100% { opacity: 0; transform: translateX(52%); }
        }
        @keyframes cluberpFrameA {
          0% { opacity: 0.2; }
          50% { opacity: 0; }
        }
        @keyframes cluberpFrameB {
          0% { opacity: 0; }
          50% { opacity: 0.2; }
        }
        @keyframes cluberpStride {
          0%, 100% { transform: translateY(0); }
          25% { transform: translateY(-6px); }
          50% { transform: translateY(0); }
          75% { transform: translateY(-6px); }
        }
        @keyframes cluberpTrail {
          0%, 100% { opacity: 0.25; transform: translateX(0) scaleX(0.7); }
          50% { opacity: 1; transform: translateX(-12px) scaleX(1.15); }
        }
        @keyframes cluberpTryDive {
          0%, 24% { opacity: 0; transform: translate(-12%, -16%) rotate(-8deg); }
          26% { opacity: 1; transform: translate(-4%, -5%) rotate(-3deg); }
          29% { opacity: 1; transform: translate(0, 0) rotate(0deg); }
          30% { transform: translate(0, 1.5%) scaleY(0.97); }
          31% { transform: translate(0, 0) scaleY(1); }
          35% { opacity: 1; }
          37%, 100% { opacity: 0; }
        }
        @keyframes cluberpTouchdown {
          0%, 28.5% { opacity: 0; transform: translateX(-50%) scale(0.3); }
          29.5% { opacity: 1; transform: translateX(-50%) scale(0.5); }
          37% { opacity: 0; transform: translateX(-50%) scale(2.2); }
          100% { opacity: 0; transform: translateX(-50%) scale(2.2); }
        }
        @keyframes cluberpRugbyCelebrate {
          0%, 35% { opacity: 0; transform: translateY(10px); }
          37% { opacity: 1; transform: translateY(0); }
          39% { transform: translateY(-14px); }
          41% { transform: translateY(0); }
          43% { transform: translateY(-14px); }
          45% { transform: translateY(0); }
          47% { opacity: 1; }
          50%, 100% { opacity: 0; transform: translateY(0); }
        }
        @keyframes cluberpTryLabel {
          0%, 30% { opacity: 0; transform: translateY(10px) scale(0.8); }
          33% { opacity: 1; transform: translateY(0) scale(1.1); }
          35% { transform: translateY(0) scale(1); }
          46% { opacity: 1; }
          49%, 100% { opacity: 0; transform: translateY(-8px) scale(1); }
        }

        /* Cricket: 50–100% of the loop */
        @keyframes cluberpStance {
          0%, 50% { opacity: 0; transform: translateY(8px); }
          54% { opacity: 0.2; transform: translateY(0); }
          57% { transform: rotate(0deg); }
          58% { transform: rotate(1deg); }
          59% { transform: rotate(0deg); }
          60% { transform: rotate(1deg); }
          61% { opacity: 0.2; transform: rotate(0deg); }
          62%, 100% { opacity: 0; }
        }
        @keyframes cluberpBacklift {
          0%, 61% { opacity: 0; }
          62% { opacity: 0.2; transform: rotate(0deg); }
          67% { opacity: 0.2; transform: rotate(-1.5deg); }
          68%, 100% { opacity: 0; }
        }
        @keyframes cluberpDrive {
          0%, 67.5% { opacity: 0; transform: rotate(-2deg); }
          68% { opacity: 0.2; transform: rotate(1.5deg); }
          70% { transform: rotate(0deg); }
          77% { opacity: 0.2; }
          78%, 100% { opacity: 0; }
        }
        @keyframes cluberpCricketCelebrate {
          0%, 77.5% { opacity: 0; transform: translateY(6px); }
          78.5% { opacity: 0.2; transform: translateY(0); }
          81% { transform: translateY(-10px); }
          83% { transform: translateY(0); }
          85% { transform: translateY(-10px); }
          87% { transform: translateY(0); }
          92% { opacity: 0.2; }
          96%, 100% { opacity: 0; }
        }
        @keyframes cluberpBallIn {
          0%, 61% { opacity: 0; transform: translate(-320px, -40px) scale(0.6); }
          62% { opacity: 1; }
          65% { transform: translate(-150px, 30px) scale(0.85); }
          68% { opacity: 1; transform: translate(0, 0) scale(1); }
          68.5%, 100% { opacity: 0; transform: translate(0, 0); }
        }
        @keyframes cluberpBatImpact {
          0%, 67.8% { opacity: 0; transform: scale(0.4); }
          68.3% { opacity: 1; transform: scale(0.7); }
          75% { opacity: 0; transform: scale(3.4); }
          100% { opacity: 0; }
        }
        @keyframes cluberpBallOut {
          0%, 68% { opacity: 0; transform: translate(0, 0) scale(1); }
          68.5% { opacity: 1; transform: translate(0, 0) scale(1); }
          80% { opacity: 0.9; transform: translate(-360px, 70px) scale(0.75); }
          84%, 100% { opacity: 0; transform: translate(-420px, 80px) scale(0.6); }
        }
        @keyframes cluberpFourLabel {
          0%, 71% { opacity: 0; transform: translateY(10px) scale(0.8); }
          74% { opacity: 1; transform: translateY(0) scale(1.1); }
          76% { transform: translateY(0) scale(1); }
          90% { opacity: 1; }
          94%, 100% { opacity: 0; transform: translateY(-8px); }
        }

        @keyframes cluberpDashForward {
          from { stroke-dashoffset: 3580; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes cluberpDashReverse {
          from { stroke-dashoffset: 0; }
          to { stroke-dashoffset: 3150; }
        }
        @keyframes cluberpDashRally {
          from { stroke-dashoffset: 1740; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes cluberpDashArc {
          from { stroke-dashoffset: 1310; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes cluberpLineRipple {
          0% { transform: scale(0.5); opacity: 0; }
          18% { opacity: 0.32; }
          100% { transform: scale(4.2); opacity: 0; }
        }
        @media (max-width: 1100px) {
          .cluberp-scene { display: none; }
        }

        @media (prefers-reduced-motion: reduce) {
          .cluberp-track-flow,
          .cluberp-track-flow-reverse,
          .cluberp-rally-1,
          .cluberp-rally-2,
          .cluberp-arc-pulse,
          .cluberp-arc-pulse-delay,
          .cluberp-ripple,
          .cluberp-scene * {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}
