/**
 * How something of the control library goes into a drawing that is not on the canvas (draw_here.js): a draft as it is, a pose
 * or a depth map with the size and the build it is rendered in. For Home's box, which gets it from the library, and for a pose
 * of a character, which only remembers which one it is.
 */

import { portablePose } from './pose_exchange.js';
import { listPoses, sizeForAspect } from './pose_library.js';
import { isDressed } from './ui_pose_build.js';
import { listedPose } from './ui_pose_drawing.js';

/** What is rendered for `item` of the library at `width` × `height`: AMB's own poses in the build chosen for them. */
export const poseUse = (item, [width, height]) => ({ id: item.id, width, height, ...(item.figure && isDressed(item.id) ? { draft: portablePose({ ...listedPose(item), view: { width, height } }) } : {}) });

/** What draw() follows for `control` ({ id, kind }), read anew: it may have been changed since. One that is gone is asked for all the same, so that drawing says so. */
export async function controlDraft({ id, kind }) {
    const item = (await listPoses(undefined, kind)).items.find(other => other.id === id) || { id };
    if (kind === 'draft') return item;
    return { ...item, use: poseUse(item, item.width && item.height ? [item.width, item.height] : sizeForAspect(item.aspect)) };
}
