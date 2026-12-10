import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';

const FADE_DURATION = 150;

/** Shows, hides and fades a window's actor, with one set of rules for every caller */
export class GVisibility {
    /** Counts decisions about whether the window is drawn, so a fade can tell that a later one superseded it */
    private fade_id = 0;

    constructor(private readonly meta: Meta.Window) {}

    private next_fade(): number {
        this.fade_id += 1;
        return this.fade_id;
    }

    private get_actor(): Meta.WindowActor | null {
        return this.meta.get_compositor_private<Meta.WindowActor | null>();
    }

    /**
     * Whether the window may be shown. Mutter shows a window when its workspace becomes active, or when
     * it's unminimized, and one shown any sooner would be drawn where it can't be used.
     */
    can_show(): boolean {
        if (this.meta.minimized) return false;
        return this.meta.located_on_workspace(global.workspace_manager.get_active_workspace());
    }

    fade_in() {
        const actor = this.get_actor();
        if (!actor) return;

        if (!this.can_show()) {
            // Still cancel a pending fade-out, so that the window is shown along with its workspace
            this.restore_opacity();
            return;
        }

        this.next_fade();

        if (actor.visible && actor.opacity >= 255) {
            // A fade-out that has only just started still reads as fully opaque
            actor.remove_transition('opacity');
            actor.opacity = 255;
            return;
        }

        actor.remove_all_transitions();
        if (actor.opacity > 250) actor.opacity = 0;
        actor.show();
        actor.ease({
            opacity: 255,
            duration: FADE_DURATION * (1 - actor.opacity / 255),
            mode: Clutter.AnimationMode.EASE_OUT_QUART,
        });
    }

    fade_out() {
        const actor = this.get_actor();
        if (!actor) return;
        const id = this.next_fade();
        if (!actor.visible) return;

        actor.remove_all_transitions();
        actor.ease({
            opacity: 0,
            duration: FADE_DURATION * (actor.opacity / 255),
            mode: Clutter.AnimationMode.EASE_IN_QUART,
            onComplete: () => {
                if (this.fade_id !== id) return;
                actor.hide();
                actor.opacity = 255;
            },
        });
    }

    show_now() {
        const actor = this.get_actor();
        if (!actor) return;

        this.next_fade();
        actor.remove_all_transitions();
        actor.opacity = 255;
        if (this.can_show()) actor.show();
    }

    hide_now() {
        const actor = this.get_actor();
        if (!actor) return;

        this.next_fade();
        actor.remove_all_transitions();
        actor.hide();
        actor.opacity = 255;
    }

    /** Stops any fade and makes the window opaque, without changing whether it's shown */
    restore_opacity() {
        const actor = this.get_actor();
        if (!actor) return;

        this.next_fade();
        actor.remove_transition('opacity');
        actor.opacity = 255;
    }

    stop_transitions() {
        this.get_actor()?.remove_all_transitions();
    }
}
