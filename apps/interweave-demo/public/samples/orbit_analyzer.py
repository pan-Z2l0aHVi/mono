from dataclasses import dataclass
import math
from typing import Iterable


@dataclass(frozen=True)
class OrbitalNode:
    name: str
    radius: float
    period: float

    @property
    def angular_velocity(self) -> float:
        return (2.0 * math.pi) / self.period if self.period > 0 else 0.0


def total_kinetic_score(nodes: Iterable[OrbitalNode]) -> float:
    """Compute a normalized orbital energy summary for demo inspection."""
    return sum((node.radius * node.angular_velocity) ** 2 for node in nodes)


if __name__ == "__main__":
    sample = [
        OrbitalNode(name="nature", radius=140.0, period=42.0),
        OrbitalNode(name="design", radius=96.0, period=28.0),
        OrbitalNode(name="engineering", radius=182.0, period=64.0),
    ]
    print(f"kinetic_score={total_kinetic_score(sample):.2f}")
