"""python plot.py : draws results/contract/gas.png from gas.json (needs matplotlib)."""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter

RESULTS = Path(__file__).resolve().parent.parent / "results" / "contract"
INK, MUTED, GRID = "#191919", "#666666", "#e4e4e4"
BLUE, ORANGE = "#257de0", "#f47230"
SERIES = {"single": ("Un par un (issue)", BLUE, "o", "-"), "batch": ("Lot Merkle (issueBatch)", ORANGE, "s", "--")}
plt.rcParams.update({"font.size": 10, "text.color": INK, "axes.labelcolor": MUTED, "xtick.color": MUTED,
                     "ytick.color": MUTED, "axes.edgecolor": GRID, "axes.spines.top": False, "axes.spines.right": False})
spaced = lambda x: f"{round(x):,}".replace(",", " ")


def gas():
    data = json.loads((RESULTS / "gas.json").read_text(encoding="utf8"))
    sizes = [row["diplomas"] for row in data["single"]]
    panels = [("Gas total pour émettre N diplômes", "totalGas", "linear"),
              ("Gas par diplôme (échelle logarithmique)", "gasPerDiploma", "log")]
    fig, axes = plt.subplots(1, 2, figsize=(10, 4.2))
    for ax, (title, key, scale) in zip(axes, panels):
        for name, (label, color, marker, style) in SERIES.items():
            values = [row[key] for row in data[name]]
            ax.plot(sizes, values, style, color=color, marker=marker, ms=8, lw=2, label=label,
                    markeredgecolor="white", markeredgewidth=1.5)
            shown = range(len(sizes)) if scale == "log" and name == "batch" else [len(sizes) - 1]
            for i in shown:
                above = name == "single" or scale == "linear"
                first = i == 0 and not above
                ax.annotate(spaced(values[i]), (sizes[i], values[i]), xytext=(8 if first else 0, 9 if above else -15),
                            textcoords="offset points", ha="left" if first else "center", fontweight="bold", fontsize=9)
        ax.set_yscale(scale)
        ax.set_xticks(sizes)
        ax.set_xlabel("Nombre de diplômes N")
        ax.set_ylabel("gasUsed")
        ax.yaxis.set_major_formatter(FuncFormatter(lambda y, _: spaced(y)))
        ax.set_title(title, fontsize=10.5, loc="left")
        ax.grid(axis="y", color=GRID, lw=0.8)
        ax.set_axisbelow(True)
    axes[0].set_ylim(bottom=0, top=axes[0].get_ylim()[1] * 1.08)
    per_diploma = [row["gasPerDiploma"] for name in SERIES for row in data[name]]
    axes[1].set_ylim(min(per_diploma) / 2, max(per_diploma) * 3)
    axes[0].legend(frameon=False, loc="upper left")
    c = data["conditions"]
    optimizer = "optimiseur désactivé" if c["optimizerRuns"] is None else f"optimiseur {c['optimizerRuns']} runs"
    fig.text(0.01, 0.01, f"gasUsed des reçus de transaction. Hardhat {c['hardhat']} (hardfork {c['hardfork']}), "
             f"solc {c['solc']}, evmVersion {c['evmVersion']}, {optimizer}.", color=MUTED, fontsize=9)
    fig.tight_layout(rect=(0, 0.05, 1, 1))
    fig.savefig(RESULTS / "gas.png", dpi=160)


if __name__ == "__main__":
    gas()
