"""python plot.py : draws the figures of results/network/ from the JSON files (needs matplotlib)."""
import json
from pathlib import Path
from statistics import mean, stdev

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

RESULTS = Path(__file__).resolve().parent.parent / "results" / "network"
INK, MUTED, GRID = "#191919", "#666666", "#e4e4e4"
BLUE, ORANGE, AQUA = "#257de0", "#f47230", "#00b894"
NETWORKS = {"pow": ("PoW", BLUE), "poa": ("PoA", ORANGE)}
ACTORS = {"university": ("Université", BLUE, "-"), "ministry": ("Ministère", ORANGE, "--"), "verifier": ("Vérificateur", AQUA, ":")}
plt.rcParams.update({"font.size": 10, "text.color": INK, "axes.labelcolor": MUTED, "xtick.color": MUTED,
                     "ytick.color": MUTED, "axes.edgecolor": GRID, "axes.spines.top": False, "axes.spines.right": False})
load = lambda name: json.loads((RESULTS / f"{name}.json").read_text(encoding="utf8"))
fr = lambda x: f"{x:.1f}".replace(".", ",")


def consensus():
    data = {n: load(f"measures-{n}")["raw"] for n in NETWORKS}
    panels = [
        ("Intervalle entre deux blocs (s)", lambda d: d["blocks"]["intervals"]),
        ("Délai de confirmation (s)", lambda d: [t["university"] for t in d["transactions"]]),
        ("CPU d'un nœud (% d'un cœur)", lambda d: [x for node in d["cpuPercentOfOneCore"] for x in node]),
    ]
    fig, axes = plt.subplots(1, 3, figsize=(10, 4))
    for ax, (title, pick) in zip(axes, panels):
        for x, (name, (label, color)) in enumerate(NETWORKS.items()):
            values = pick(data[name])
            jitter = [x - 0.18 + 0.36 * ((i * 0.618) % 1) for i in range(len(values))]
            ax.scatter(jitter, values, s=22, color=color, alpha=0.45, linewidths=0)
            ax.errorbar(x + 0.3, mean(values), yerr=stdev(values), fmt="o", ms=7, color=INK, capsize=4, lw=1.5)
            ax.annotate(fr(mean(values)), (x + 0.3, mean(values)), xytext=(8, 0), textcoords="offset points", va="center", fontweight="bold")
        ax.set_xticks([0, 1], [f"{label}\n(n = {len(pick(data[n]))})" for n, (label, _) in NETWORKS.items()])
        ax.set_xlim(-0.4, 1.75)
        ax.set_ylim(bottom=min(0, ax.get_ylim()[0]))
        ax.set_title(title, fontsize=10.5, loc="left")
        ax.grid(axis="y", color=GRID, lw=0.8)
        ax.set_axisbelow(True)
    fig.text(0.01, 0.01, "Points : mesures. Point noir : moyenne ± écart-type.", color=MUTED, fontsize=9)
    fig.tight_layout(rect=(0, 0.05, 1, 1))
    fig.savefig(RESULTS / "consensus.png", dpi=160)


def resilience():
    fig, axes = plt.subplots(2, 1, figsize=(10, 7.5))
    short = {"node stopped then restarted": "Arrêt", "node disconnected for a short time": "Déconnexion",
             "network partition with conflicting transactions": "Partition", "Clique signers stopped": "Arrêt de signataires"}
    for ax, (name, (label, _)) in zip(axes, NETWORKS.items()):
        data = load(f"resilience-{name}")
        for i, (actor, (text, color, style)) in enumerate(ACTORS.items()):
            # A stopped node has no height: NaN leaves a gap in its line.
            heights = [float("nan") if s["heights"][i] is None else s["heights"][i] for s in data["samples"]]
            ax.plot([s["seconds"] for s in data["samples"]], heights, style, color=color, lw=2, label=text)
        for t in data["tests"]:
            start = t["steps"][0]["seconds"]
            ax.axvline(start, color=GRID, lw=1)
            ax.annotate(short[t["name"]], (start, 1), xycoords=("data", "axes fraction"), xytext=(4, -4), textcoords="offset points", va="top", color=MUTED)
        ax.set_title(f"{label} : hauteur de la chaîne vue par chaque nœud", loc="left", fontsize=10.5, pad=10)
        ax.set_ylabel("Numéro de bloc")
        ax.set_ylim(top=ax.get_ylim()[1] + 0.12 * (ax.get_ylim()[1] - ax.get_ylim()[0]))
        ax.grid(axis="y", color=GRID, lw=0.8)
        ax.legend(frameon=False, loc="lower right")
    axes[-1].set_xlabel("Temps depuis le début du test (s)")
    fig.tight_layout()
    fig.savefig(RESULTS / "resilience.png", dpi=160)


if __name__ == "__main__":
    consensus()
    resilience()
