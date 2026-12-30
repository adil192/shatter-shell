import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';

const FADE_DURATION = 150;

/**
 * Shows, hides and fades a window's actor, with one set of rules for every caller. Fades only stop the
 * actor's opacity transition, so that they don't cut short its movement or GNOME's own animations.
 */
export class GVisibility {
    /** Counts the decisions about whether the window is drawn, so that an outdated fade-out can't hide it. */
    private fade_id = 0;
    /** Whether the latest decision hides the window. */
    private fade_hides = false;

    constructor(private readonly meta: Meta.Window) {}

    /** Records a new decision, which outdates any running fade, and returns its id. */
    private next_fade({ hides }: { hides: boolean }): number {
        this.fade_id += 1;
        this.fade_hides = hides;
        return this.fade_id;
    }

    private get_actor(): Meta.WindowActor | null {
        return this.meta.get_compositor_private<Meta.WindowActor | null>();
    }

    /** Mutter shows the window itself once its workspace is active or it's unminimized. */
    can_show(): boolean {
        if (this.meta.minimized) return false;
        return this.meta.located_on_workspace(global.workspace_manager.get_active_workspace());
    }

    fade_in() {
        const actor = this.get_actor();
        if (!actor) return;

        if (!this.can_show()) {
            // Mutter would show it with its workspace, but a pending fade-out would hide it again
            this.restore_opacity();
            return;
        }

        this.next_fade({ hides: false });

        if (actor.visible && actor.opacity >= 255) {
            // A fade-out that has just started is still opaque
            actor.remove_transition('opacity');
            actor.opacity = 255;
            return;
        }

        actor.remove_transition('opacity');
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
        const id = this.next_fade({ hides: true });
        if (!actor.visible) return;

        actor.remove_transition('opacity');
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

        this.next_fade({ hides: false });
        actor.remove_transition('opacity');
        actor.opacity = 255;
        if (this.can_show()) actor.show();
    }

    hide_now() {
        const actor = this.get_actor();
        if (!actor) return;

        this.next_fade({ hides: true });
        actor.remove_transition('opacity');
        actor.hide();
        actor.opacity = 255;
    }

    restore_opacity() {
        const actor = this.get_actor();
        if (!actor) return;

        this.next_fade({ hides: false });
        actor.remove_transition('opacity');
        actor.opacity = 255;
    }

    /** Skips to the end of a running fade, which hides the window if it was fading out. */
    finish_fade() {
        const actor = this.get_actor();
        if (!actor) return;

        actor.remove_transition('opacity');

        // Goes by the decision, as a fade-out that has just started is still opaque
        if (this.fade_hides) {
            if (actor.visible) this.hide_now();
        } else if (actor.opacity < 255) {
            this.restore_opacity();
        }
    }
}
