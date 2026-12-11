"""Unified model grouping control hub tests: abstract/physical modes, cross-mode sync, and AI Workbench alignment."""

import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import ai_toolbox_catalog, folder_types, mcp_routes, model_catalog, model_type_listing


class FakeFolderPaths:
    def __init__(self, mapping):
        self.folder_names_and_paths = {k: (v, {'.safetensors', '.gguf'}) for k, v in mapping.items()}

    def get_folder_paths(self, name):
        if name not in self.folder_names_and_paths:
            raise KeyError(name)
        return list(self.folder_names_and_paths[name][0])


class FolderGroupsSyncTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.cfg_path = root / "config.json"

        # Simulate realistic ComfyUI folder layout with multi-path & alias directories.
        self.ckpt_a = root / "models" / "checkpoints"
        self.ckpt_b = root / "extra" / "checkpoints"  # empty second path (must NOT cause "(1)" suffix)
        self.unet_dir = root / "models" / "unet"
        self.diff_dir = root / "models" / "diffusion_models"  # empty
        self.lora_dir = root / "models" / "loras"
        self.te_dir = root / "models" / "text_encoders"
        self.clip_dir = root / "models" / "clip"
        self.vae_dir = root / "models" / "vae"
        for d in (self.ckpt_a, self.ckpt_b, self.unet_dir, self.diff_dir,
                  self.lora_dir, self.te_dir, self.clip_dir, self.vae_dir):
            d.mkdir(parents=True)

        (self.ckpt_a / "base_sdxl.safetensors").write_bytes(b"ckpt1")
        (self.unet_dir / "anima_main.safetensors").write_bytes(b"unet1")
        (self.unet_dir / "wan_q5.gguf").write_bytes(b"unet2")
        (self.lora_dir / "style_a.safetensors").write_bytes(b"lora1")
        (self.te_dir / "qwen_te.safetensors").write_bytes(b"te1")
        (self.te_dir / "t5_te.safetensors").write_bytes(b"te2")
        (self.clip_dir / "clip_l.safetensors").write_bytes(b"clip1")
        (self.clip_dir / "clip_g.safetensors").write_bytes(b"clip2")
        (self.clip_dir / "clip_extra.safetensors").write_bytes(b"clip3")
        (self.vae_dir / "sdxl_vae.safetensors").write_bytes(b"vae1")

        self.fake_fp = FakeFolderPaths({
            "checkpoints": [str(self.ckpt_a), str(self.ckpt_b)],
            "diffusion_models": [str(self.unet_dir), str(self.diff_dir)],
            "loras": [str(self.lora_dir)],
            "text_encoders": [str(self.te_dir), str(self.clip_dir)],
            "vae": [str(self.vae_dir)],
        })

    def _patch_env(self):
        return (
            mock.patch.object(folder_types, "folder_paths", self.fake_fp),
            mock.patch.object(model_catalog, "folder_paths", self.fake_fp),
            mock.patch.object(model_type_listing, "folder_paths", self.fake_fp),
            mock.patch.object(folder_types, "config_path", return_value=str(self.cfg_path)),
        )

    def _write_cfg(self, data):
        self.cfg_path.write_text(json.dumps(data), encoding="utf-8")

    def test_abstract_mode_merges_multi_path_and_matches_ai_workbench_order(self):
        self._write_cfg({
            "folder_view_mode": "abstract",
            "folder_types_config": [
                {"type": "loras", "visible": True},
                {"type": "diffusion_models", "visible": True},
                {"type": "checkpoints", "visible": True},
                {"type": "text_encoders", "visible": True},
                {"type": "vae", "visible": False},
            ],
        })
        ai_toolbox_catalog.forget()
        self.addCleanup(ai_toolbox_catalog.forget)
        p1, p2, p3, p4 = self._patch_env()
        with p1, p2, p3, p4:
            folders_payload = model_catalog._collect_folders()
            groups = folders_payload["folders"]
            self.assertEqual(folders_payload["mode"], "abstract")
            self.assertEqual([g["group_id"] for g in groups],
                             ["loras", "diffusion_models", "checkpoints", "text_encoders"])
            # Labels stay canonical (diffusion_models, checkpoints without "(1)"), never disk basename "unet".
            self.assertEqual([g["label"] for g in groups],
                             ["loras", "diffusion_models", "checkpoints", "text_encoders"])
            counts = {g["group_id"]: g["model_count"] for g in groups}
            self.assertEqual(counts, {"loras": 1, "diffusion_models": 2, "checkpoints": 1, "text_encoders": 5})

            # Merged text_encoders lists both text_encoders (2) and clip (3) = 5 models.
            te_models = model_type_listing._collect_group_models("text_encoders")
            self.assertEqual(len(te_models), 5)
            self.assertEqual({m["path_idx"] for m in te_models}, {0, 1})

            # AI Workbench catalog models carry the exact same group IDs and user-configured order.
            tb_models = ai_toolbox_catalog.models(fresh=True)
            tb_groups = sorted({(m["group_order"], m["group"]) for m in tb_models})
            self.assertEqual([g for _, g in tb_groups],
                             ["loras", "diffusion_models", "checkpoints", "text_encoders"])
            self.assertEqual(sum(1 for m in tb_models if m["group"] == "diffusion_models"), 2)
            self.assertEqual(sum(1 for m in tb_models if m["group"] == "text_encoders"), 5)
            # Hidden VAE is excluded from both Models page and AI Workbench.
            self.assertFalse(any(m["type"] == "vae" for m in tb_models))

    def test_physical_mode_syncs_disk_folder_names_and_order_to_ai_workbench(self):
        self._write_cfg({
            "folder_view_mode": "physical",
            "physical_folders_config": [
                {"type": "unet", "visible": True},
                {"type": "clip", "visible": True},
                {"type": "text_encoders", "visible": True},
                {"type": "checkpoints", "visible": True},
                {"type": "loras", "visible": True},
                {"type": "diffusion_models", "visible": True},
                {"type": "vae", "visible": False},
            ],
        })
        ai_toolbox_catalog.forget()
        self.addCleanup(ai_toolbox_catalog.forget)
        p1, p2, p3, p4 = self._patch_env()
        with p1, p2, p3, p4:
            folders_payload = model_catalog._collect_folders()
            groups = folders_payload["folders"]
            self.assertEqual(folders_payload["mode"], "physical")
            self.assertEqual([g["group_id"] for g in groups],
                             ["unet", "clip", "text_encoders", "checkpoints", "loras", "diffusion_models"])
            self.assertEqual(len(model_type_listing._collect_group_models("clip")), 3)
            self.assertEqual(len(model_type_listing._collect_group_models("text_encoders")), 2)
            self.assertEqual(len(model_type_listing._collect_group_models("unet")), 2)

            tb_models = ai_toolbox_catalog.models(fresh=True)
            tb_groups = sorted({(m["group_order"], m["group"]) for m in tb_models})
            self.assertEqual([g for _, g in tb_groups],
                             ["unet", "clip", "text_encoders", "checkpoints", "loras"])
            # Physical models retain their real ComfyUI type for loaders/MCP while displaying disk group.
            unet_rows = [m for m in tb_models if m["group"] == "unet"]
            self.assertEqual(len(unet_rows), 2)
            self.assertTrue(all(m["type"] == "diffusion_models" for m in unet_rows))
            clip_rows = [m for m in tb_models if m["group"] == "clip"]
            self.assertEqual(len(clip_rows), 3)
            self.assertTrue(all(m["type"] == "text_encoders" for m in clip_rows))

            # Main models picker preserves physical group & order too.
            with mock.patch.object(mcp_routes.ai_toolbox, "favorites", return_value={"models": []}), \
                    mock.patch("api.mcp_canvas_edit.draws_picture", return_value=True):
                picked = mcp_routes.main_models()
            by_file = {item["file"]: item for item in picked}
            self.assertEqual(by_file["anima_main.safetensors"]["group"], "unet")
            self.assertEqual(by_file["anima_main.safetensors"]["group_order"], 0)
            self.assertEqual(by_file["base_sdxl.safetensors"]["group"], "checkpoints")
            self.assertEqual(by_file["base_sdxl.safetensors"]["group_order"], 3)

    def test_cross_mode_config_sync_keeps_abstract_and_physical_aligned(self):
        p1, p2, p3, p4 = self._patch_env()
        with p1, p2, p3, p4:
            # Editing abstract config syncs physical visibility and order.
            cfg = {
                "folder_view_mode": "abstract",
                "folder_types_config": [
                    {"type": "text_encoders", "visible": True},
                    {"type": "diffusion_models", "visible": True},
                    {"type": "loras", "visible": False},
                    {"type": "checkpoints", "visible": True},
                    {"type": "vae", "visible": False},
                ],
            }
            folder_types.sync_folder_configs(cfg, "folder_types_config")
            phys_vis = {item["type"]: item["visible"] for item in cfg["physical_folders_config"]}
            phys_shown = [item["type"] for item in cfg["physical_folders_config"] if item["visible"]]
            self.assertEqual(phys_vis["loras"], False)
            self.assertEqual(phys_vis["vae"], False)
            self.assertEqual(phys_vis["unet"], True)
            self.assertEqual(phys_vis["clip"], True)
            self.assertEqual(phys_shown[:4], ["text_encoders", "clip", "unet", "diffusion_models"])

            # Editing physical config: hiding empty diffusion_models while keeping unet visible keeps abstract type visible.
            cfg["physical_folders_config"] = [
                {"type": "checkpoints", "visible": True},
                {"type": "unet", "visible": True},
                {"type": "clip", "visible": False},
                {"type": "text_encoders", "visible": False},
                {"type": "diffusion_models", "visible": False},
                {"type": "loras", "visible": True},
                {"type": "vae", "visible": False},
            ]
            folder_types.sync_folder_configs(cfg, "physical_folders_config")
            abs_vis = {item["type"]: item["visible"] for item in cfg["folder_types_config"]}
            abs_shown = [item["type"] for item in cfg["folder_types_config"] if item["visible"]]
            self.assertEqual(abs_vis["diffusion_models"], True)
            self.assertEqual(abs_vis["text_encoders"], False)
            self.assertEqual(abs_shown, ["checkpoints", "diffusion_models", "loras"])

            # Abstract settings list reports merged disk folder names for transparency.
            self._write_cfg(cfg)
            listed = folder_types.list_all_folder_types()
            by_type = {item["type"]: item for item in listed["folder_types"]}
            self.assertEqual(by_type["diffusion_models"]["folders"], ["unet", "diffusion_models"])
            self.assertEqual(by_type["text_encoders"]["folders"], ["text_encoders", "clip"])


if __name__ == "__main__":
    unittest.main()
