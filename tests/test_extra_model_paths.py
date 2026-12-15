"""Host registration, model locators and scanner agree on extra model disks."""
import asyncio
import json
import os
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest import mock
from urllib.parse import parse_qsl, urlsplit

import folder_paths
from utils.extra_config import load_extra_path_config

import isolated_layout  # noqa: F401
import scraper
from api import (ai_toolbox_catalog, folder_types, mcp_tools, media_routes, model_catalog,
                 model_media, model_metadata, model_type_listing, path_utils, quick_index,
                 scan_summary, scanner)
from test_model_paths_linked import link_folder


def call(handler, **query):
    return asyncio.run(handler(SimpleNamespace(query=query)))


class ExtraModelPaths(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.config = self.base / 'config.json'
        self.local = self.base / 'models' / 'loras'
        self.local.mkdir(parents=True)
        self.write(self.local, 'same')
        self.write(self.local, 'old-bird')
        self.registry = {'loras': ([str(self.local)], {'.safetensors'})}
        self.enterContext(mock.patch.object(folder_paths, 'folder_names_and_paths', self.registry))
        self.enterContext(mock.patch.object(folder_types, 'config_path', return_value=str(self.config)))

    @staticmethod
    def write(directory, stem):
        directory.mkdir(parents=True, exist_ok=True)
        (directory / (stem + '.safetensors')).write_bytes(b'fixture')

    def extras(self):
        yaml = self.base / 'extra_model_paths.yaml'
        yaml.write_text('first:\n  base_path: ./more/\n  is_default: true\n  loras: MyLoras/\n'
                        'second:\n  loras: |\n    ./other/LoRAs/\n    ./Lora\n    ./fifth/\n', encoding='utf8')
        for name, stem in [('more/MyLoras', 'same'), ('other/LoRAs', 'birds'), ('Lora', 'bird'), ('fifth', 'cat')]:
            self.write(self.base / name, stem)
        load_extra_path_config(str(yaml))

    def test_yaml_and_both_modes(self):
        self.extras()
        for mode in ['physical', 'abstract']:
            self.config.write_text(json.dumps({'folder_view_mode': mode}), encoding='utf8')
            groups = model_catalog._collect_folders()['folders']
            self.assertEqual(len(groups), 5 if mode == 'physical' else 1)
            self.assertEqual(sum(group['model_count'] for group in groups), 6)
            self.assertEqual({root['path_idx'] for root in folder_types.get_active_model_roots()}, set(range(5)))
            self.assertEqual(len(scanner._global_scan_plan({})), 5)
            self.assertEqual(scan_summary._pickable()['total'], 6)
            self.assertEqual(len(ai_toolbox_catalog._models()), 6)
            quick = json.loads(call(quick_index.api_quick_index).text)['models']
            self.assertEqual([m['path_idx'] for m in quick if m['filename'] == 'same.safetensors'], [0, 1])
        self.assertEqual(len(model_type_listing._collect_group_models('loras')), 6)
        response = call(model_type_listing.api_get_type_models, type='loras', all_roots='1')
        self.assertIn(4, {m['path_idx'] for m in json.loads(response.text)['models']})
        self.assertEqual(model_catalog._find_model_sync('bird.safetensors', ['loras'])['path_idx'], 3)
        self.assertEqual(model_catalog._find_model_sync('same.safetensors')['path_idx'], 0)
        self.assertEqual(mcp_tools.search_models('cat', type='loras')['models'][0]['model_id'], 'loras:4:cat.safetensors')

    def test_upgrade_once_and_respect_subsequent_choices(self):
        self.extras()
        cfg = {'folder_view_mode': 'physical', 'folder_defaults_version': 2,
               'folder_types_config': [{'type': 'loras', 'visible': True}],
               'physical_folders_config': [{'type': 'loras', 'visible': True}, {'type': 'MyLoras', 'visible': False}]}
        self.config.write_text(json.dumps(cfg), encoding='utf8')
        self.assertTrue(folder_types.upgrade_folder_defaults())
        self.assertEqual(len(folder_types.get_active_model_roots()), 5)
        cfg = json.loads(self.config.read_text(encoding='utf8'))
        cfg['physical_folders_config'] = folder_types.list_all_folder_types()['folder_types']
        for row in cfg['physical_folders_config']:
            row['visible'] = row['type'] != 'MyLoras'
        folder_types.sync_folder_configs(cfg, 'physical_folders_config')
        self.config.write_text(json.dumps(cfg), encoding='utf8')
        self.assertFalse(folder_types.upgrade_folder_defaults())
        self.assertEqual(len(folder_types.get_active_model_roots()), 4)
        self.assertTrue(cfg['folder_types_config'][0]['visible'])
        cfg['folder_types_config'][0]['visible'] = False
        folder_types.sync_folder_configs(cfg, 'folder_types_config')
        self.config.write_text(json.dumps(cfg), encoding='utf8')
        self.assertEqual(folder_types.get_active_model_roots(), [])

    @unittest.skipUnless(os.name == 'nt', 'Windows drive names')
    def test_volume_root_without_walking_a_drive(self):
        self.registry['loras'][0].append('D:\\')
        with mock.patch.object(os.path, 'isdir', return_value=True), mock.patch.object(os.path, 'realpath', side_effect=str):
            self.assertIn('D:', folder_types.get_active_physical_basenames())

    def test_external_directory_link(self):
        temp = tempfile.TemporaryDirectory(dir=os.environ.get('AMB_TEST_SECOND_VOLUME'))
        self.addCleanup(temp.cleanup)
        disk = Path(temp.name)
        self.write(disk / 'styles', 'ink')
        self.write(disk / '.amb', 'ignored')
        if not link_folder(self.local / 'other', disk):
            self.skipTest("directory links not available")
        self.assertTrue(link_folder(disk / 'cycle', self.local))
        self.assertTrue(link_folder(disk / 'styles' / 'loop', disk))
        self.write(self.base / 'private', 'secret')
        self.assertTrue(link_folder(disk / 'escape', self.base / 'private'))
        tree = model_catalog._collect_folders()['folders'][0]['folders']
        self.assertEqual(set(tree), {'/', '/other', '/other/styles'})
        self.assertEqual(scraper.count_scan_files(str(self.local), []), 3)
        with mock.patch('sys.argv', ['scraper.py', str(self.local), '--offline-only', '--skip-rename', '--skip-media']):
            scraper.main()
        self.assertTrue((disk / 'styles/ink.info').is_file())
        self.assertFalse((self.base / 'private/secret.info').exists())
        self.assertEqual(scan_summary._pickable()['total'], 3)
        self.assertEqual(len(model_type_listing._collect_group_models('loras')), 3)
        rel = 'other/styles/ink.safetensors'
        row = model_catalog._resolve_paths_to_model_info_sync([rel], ['loras'], True)[rel]
        self.assertEqual(row['subfolder'], '/other/styles')
        self.assertEqual(mcp_tools.search_models('ink')['models'][0]['model_id'], 'loras:0:' + rel)
        self.assertTrue(os.path.samefile(mcp_tools._resolve_model('loras:0:' + rel)[3], disk / 'styles/ink.safetensors'))
        location = dict(type='loras', path_idx=0, subfolder='/other/styles', filename='ink.safetensors')
        folder, name = model_media._cover_target(location)

        async def stage(path):
            Path(path).write_bytes(b'png')

        asyncio.run(model_media._handle_custom_cover(folder, name, stage))
        self.assertEqual((disk / 'styles/ink.preview.png').read_bytes(), b'png')

        async def replacement(path):
            Path(path).write_bytes(b'new')

        asyncio.run(model_media._handle_custom_cover(folder, name, replacement))
        self.assertEqual((disk / 'styles/ink.preview.png').read_bytes(), b'new')
        backups = list((disk / 'styles/.amb/amb-next-covers').glob('previous-*/ink.preview.png'))
        self.assertEqual([path.read_bytes() for path in backups], [b'png'])
        url = model_catalog._find_model_sync(rel)['preview_url']
        query = dict(parse_qsl(urlsplit(url).query))
        self.assertEqual(call(media_routes.api_serve_image, **query).status, 200)
        (disk / 'styles/private.png').write_bytes(b'private')
        self.assertNotEqual(call(media_routes.api_serve_image, **dict(query, filename='private.png')).status, 200)
        self.assertEqual(model_metadata._update_metadata({}, dict(location, custom_name='Ink')).status, 200)
        saved = json.loads((disk / 'styles/ink.anomalous.json').read_text(encoding='utf-8'))
        self.assertEqual(saved['custom_name'], 'Ink')
        self.assertFalse(list((disk / 'styles').glob('.write-*.tmp')))
        with self.assertRaises(ValueError):
            path_utils.resolve_within(str(self.local), 'other', 'styles')
        for sub in ['other/escape', 'other/cycle', 'other/styles/loop', 'other/../other', '../private',
                    'D:/other', 'D:other', '//host/share', r'\\?\C:\private', r'other\..\private']:
            with self.assertRaises(ValueError, msg=sub):
                path_utils.resolve_folder_subdir('loras', 0, sub)

    def test_edits_never_fall_back_to_another_root(self):
        self.extras()
        for bad in [dict(path_idx=99), dict(path_idx=2), dict(path_idx='x'), dict(subfolder='../loras'),
                    dict(filename=r'..\same.safetensors'), dict(filename='same.safetensors:stream')]:
            data = dict(type='loras', filename='same.safetensors', custom_name='Wrong')
            data.update(bad)
            self.assertGreaterEqual(model_metadata._update_metadata({}, data).status, 400)
        self.assertFalse(list(self.base.rglob('*.anomalous.json')))
