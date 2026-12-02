import { ArrowDown, ArrowUpRight } from "lucide-react";
import { Icon } from "../design-system/Icon";

export function ArrowIcon({ down = false }: { down?: boolean }) {
  return (
    <Icon
      icon={down ? ArrowDown : ArrowUpRight}
      size="sm"
      className="arrow-icon"
    />
  );
}
