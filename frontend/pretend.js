// Pretend answers, for designing the panel in a normal browser without After Effects or Claude.
window.createPretendLink = function ({ onStep }) {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const steps = {
    cut: ["Looking at your character", "Studying the artwork", "Testing the cuts", "Building it in After Effects"],
    animate: ["Getting to know the character", "Trying out the motion", "Adding it to After Effects"],
    better: ["Asking the judge what to improve", "Making the animation better", "Refining the motion (2)", "The judge scored it 8/10", "Adding it to After Effects"],
  };
  return {
    wake: async () => "",
    characters: async () => [{ name: "polo guy.ai", file: "1" }, { name: "red hair.ai", file: "2" }],
    mute: async () => true,
    async run({ kind, action }) {
      for (const step of steps[kind]) { onStep(step); await wait(1200); }
      if (action.includes("turn")) return { state: "failed", text: `Can't animate "${action}" with this sprite. Turning around needs a back view.\nMissing: a back view.`, ideas: [] };
      return kind === "cut"
        ? { state: "done", text: "Done! I cut it into 16 moving parts. It's open in After Effects, so take a look.\nA clear side view with an open palm, so waving will look great. It can't turn around.", ideas: ["wave", "jump", "cheer"] }
        : { state: "done", text: `Done! Press Space to watch it.${kind === "better" ? "\nThe judge gave it 8/10. It was 6/10 before. What could be better: Tilt the head toward the raised hand." : ""}`, ideas: [] };
    },
  };
};
