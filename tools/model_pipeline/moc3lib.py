"""Minimal reader/writer for Live2D .moc3 files (format version 1 / Cubism 3.0).

Layout: 64-byte header, section-offset table at 0x40, count info, canvas info,
then one array per section. The same schema drives reading and writing.
"""
import struct
import numpy as np

COUNT_KEYS = ['parts', 'deformers', 'warpDeformers', 'rotationDeformers', 'artMeshes',
              'parameters', 'partKeyforms', 'warpDeformerKeyforms', 'rotationDeformerKeyforms',
              'artMeshKeyforms', 'keyformPositions', 'keyformBindingIndices', 'keyformBindings',
              'parameterBindings', 'keys', 'uvs', 'positionIndices', 'drawableMasks',
              'drawOrderGroups', 'drawOrderGroupObjects']

# (section name, dtype, count key). dtype 'id' = 64-byte string, 'rt' = 8-byte runtime slot.
SCHEMA = [
    ('parts.rt0', 'rt', 'parts'),
    ('parts.ids', 'id', 'parts'),
    ('parts.keyformBindingSourcesIndices', 'i4', 'parts'),
    ('parts.keyformSourcesBeginIndices', 'i4', 'parts'),
    ('parts.keyformSourcesCounts', 'i4', 'parts'),
    ('parts.isVisible', 'i4', 'parts'),
    ('parts.isEnabled', 'i4', 'parts'),
    ('parts.parentPartIndices', 'i4', 'parts'),
    ('deformers.rt0', 'rt', 'deformers'),
    ('deformers.ids', 'id', 'deformers'),
    ('deformers.keyformBindingSourcesIndices', 'i4', 'deformers'),
    ('deformers.isVisible', 'i4', 'deformers'),
    ('deformers.isEnabled', 'i4', 'deformers'),
    ('deformers.parentPartIndices', 'i4', 'deformers'),
    ('deformers.parentDeformerIndices', 'i4', 'deformers'),
    ('deformers.types', 'i4', 'deformers'),
    ('deformers.specificSourcesIndices', 'i4', 'deformers'),
    ('warpDeformers.keyformBindingSourcesIndices', 'i4', 'warpDeformers'),
    ('warpDeformers.keyformSourcesBeginIndices', 'i4', 'warpDeformers'),
    ('warpDeformers.keyformSourcesCounts', 'i4', 'warpDeformers'),
    ('warpDeformers.vertexCounts', 'i4', 'warpDeformers'),
    ('warpDeformers.rows', 'u4', 'warpDeformers'),
    ('warpDeformers.columns', 'u4', 'warpDeformers'),
    ('rotationDeformers.keyformBindingSourcesIndices', 'i4', 'rotationDeformers'),
    ('rotationDeformers.keyformSourcesBeginIndices', 'i4', 'rotationDeformers'),
    ('rotationDeformers.keyformSourcesCounts', 'i4', 'rotationDeformers'),
    ('rotationDeformers.baseAngles', 'f4', 'rotationDeformers'),
    ('artMeshes.rt0', 'rt', 'artMeshes'),
    ('artMeshes.rt1', 'rt', 'artMeshes'),
    ('artMeshes.rt2', 'rt', 'artMeshes'),
    ('artMeshes.rt3', 'rt', 'artMeshes'),
    ('artMeshes.ids', 'id', 'artMeshes'),
    ('artMeshes.keyformBindingSourcesIndices', 'i4', 'artMeshes'),
    ('artMeshes.keyformSourcesBeginIndices', 'i4', 'artMeshes'),
    ('artMeshes.keyformSourcesCounts', 'i4', 'artMeshes'),
    ('artMeshes.isVisible', 'i4', 'artMeshes'),
    ('artMeshes.isEnabled', 'i4', 'artMeshes'),
    ('artMeshes.parentPartIndices', 'i4', 'artMeshes'),
    ('artMeshes.parentDeformerIndices', 'i4', 'artMeshes'),
    ('artMeshes.textureNos', 'u4', 'artMeshes'),
    ('artMeshes.drawableFlags', 'u1', 'artMeshes'),
    ('artMeshes.vertexCounts', 'i4', 'artMeshes'),
    ('artMeshes.uvSourcesBeginIndices', 'i4', 'artMeshes'),
    ('artMeshes.positionIndexSourcesBeginIndices', 'i4', 'artMeshes'),
    ('artMeshes.positionIndexSourcesCounts', 'i4', 'artMeshes'),
    ('artMeshes.drawableMaskSourcesBeginIndices', 'i4', 'artMeshes'),
    ('artMeshes.drawableMaskSourcesCounts', 'i4', 'artMeshes'),
    ('parameters.rt0', 'rt', 'parameters'),
    ('parameters.ids', 'id', 'parameters'),
    ('parameters.maxValues', 'f4', 'parameters'),
    ('parameters.minValues', 'f4', 'parameters'),
    ('parameters.defaultValues', 'f4', 'parameters'),
    ('parameters.isRepeat', 'i4', 'parameters'),
    ('parameters.decimalPlaces', 'u4', 'parameters'),
    ('parameters.parameterBindingSourcesBeginIndices', 'i4', 'parameters'),
    ('parameters.parameterBindingSourcesCounts', 'i4', 'parameters'),
    ('partKeyforms.drawOrders', 'f4', 'partKeyforms'),
    ('warpDeformerKeyforms.opacities', 'f4', 'warpDeformerKeyforms'),
    ('warpDeformerKeyforms.keyformPositionSourcesBeginIndices', 'i4', 'warpDeformerKeyforms'),
    ('rotationDeformerKeyforms.opacities', 'f4', 'rotationDeformerKeyforms'),
    ('rotationDeformerKeyforms.angles', 'f4', 'rotationDeformerKeyforms'),
    ('rotationDeformerKeyforms.originX', 'f4', 'rotationDeformerKeyforms'),
    ('rotationDeformerKeyforms.originY', 'f4', 'rotationDeformerKeyforms'),
    ('rotationDeformerKeyforms.scales', 'f4', 'rotationDeformerKeyforms'),
    ('rotationDeformerKeyforms.isReflectX', 'i4', 'rotationDeformerKeyforms'),
    ('rotationDeformerKeyforms.isReflectY', 'i4', 'rotationDeformerKeyforms'),
    ('artMeshKeyforms.opacities', 'f4', 'artMeshKeyforms'),
    ('artMeshKeyforms.drawOrders', 'f4', 'artMeshKeyforms'),
    ('artMeshKeyforms.keyformPositionSourcesBeginIndices', 'i4', 'artMeshKeyforms'),
    ('keyformPositions.xys', 'f4', 'keyformPositions'),
    ('keyformBindingIndices.indices', 'i4', 'keyformBindingIndices'),
    ('keyformBindings.parameterBindingIndexSourcesBeginIndices', 'i4', 'keyformBindings'),
    ('keyformBindings.parameterBindingIndexSourcesCounts', 'i4', 'keyformBindings'),
    ('parameterBindings.keysSourcesBeginIndices', 'i4', 'parameterBindings'),
    ('parameterBindings.keysSourcesCounts', 'i4', 'parameterBindings'),
    ('keys.values', 'f4', 'keys'),
    ('uvs.xys', 'f4', 'uvs'),
    ('positionIndices.indices', 'u2', 'positionIndices'),
    ('drawableMasks.artMeshSourcesIndices', 'i4', 'drawableMasks'),
    ('drawOrderGroups.objectSourcesBeginIndices', 'i4', 'drawOrderGroups'),
    ('drawOrderGroups.objectSourcesCounts', 'i4', 'drawOrderGroups'),
    ('drawOrderGroups.objectSourcesTotalCounts', 'i4', 'drawOrderGroups'),
    ('drawOrderGroups.maximumDrawOrders', 'u4', 'drawOrderGroups'),
    ('drawOrderGroups.minimumDrawOrders', 'u4', 'drawOrderGroups'),
    ('drawOrderGroupObjects.types', 'u4', 'drawOrderGroupObjects'),
    ('drawOrderGroupObjects.indices', 'i4', 'drawOrderGroupObjects'),
    ('drawOrderGroupObjects.selfIndices', 'i4', 'drawOrderGroupObjects'),
]
N_EMPTY_TRAILING = 12  # sections 89..100 present in v1 files, pointing at end of file
TABLE_OFF = 0x40
COUNT_OFF = 0x7c0
CANVAS_OFF = 0x840
DATA_OFF = 0x880


def _size(dt):
    return {'id': 64, 'rt': 8, 'i4': 4, 'u4': 4, 'f4': 4, 'u2': 2, 'u1': 1}[dt]


def read(path):
    d = open(path, 'rb').read()
    assert d[:4] == b'MOC3'
    offs = struct.unpack_from('<480I', d, TABLE_OFF)
    counts = dict(zip(COUNT_KEYS, struct.unpack_from('<20I', d, offs[0])))
    ppu, ox, oy, w, h = struct.unpack_from('<5f', d, offs[1])
    moc = {'version': d[4], 'counts': counts,
           'canvas': dict(ppu=ppu, originX=ox, originY=oy, width=w, height=h, flags=d[offs[1] + 20])}
    for i, (name, dt, ck) in enumerate(SCHEMA):
        n = counts[ck]
        o = offs[2 + i]
        if dt == 'id':
            moc[name] = [d[o + 64 * k:o + 64 * k + 64].split(b'\0')[0].decode() for k in range(n)]
        elif dt == 'rt':
            continue
        else:
            moc[name] = np.frombuffer(d, dtype='<' + dt, count=n, offset=o).copy()
    return moc


def write(moc, path):
    counts = moc['counts']
    out = bytearray(DATA_OFF)
    out[0:4] = b'MOC3'
    out[4] = moc.get('version', 1)
    offs = [COUNT_OFF, CANVAS_OFF]
    struct.pack_into('<20I', out, COUNT_OFF, *[counts[k] for k in COUNT_KEYS])
    c = moc['canvas']
    struct.pack_into('<5f', out, CANVAS_OFF, c['ppu'], c['originX'], c['originY'], c['width'], c['height'])
    out[CANVAS_OFF + 20] = c.get('flags', 0)
    for name, dt, ck in SCHEMA:
        n = counts[ck]
        if len(out) % 64:
            out += bytes(64 - len(out) % 64)
        offs.append(len(out))
        if dt == 'id':
            ids = moc[name]
            assert len(ids) == n, name
            for s in ids:
                b = s.encode()
                assert len(b) < 64
                out += b + bytes(64 - len(b))
        elif dt == 'rt':
            out += bytes(8 * n)
        else:
            a = np.asarray(moc[name], dtype='<' + dt)
            assert a.shape == (n,), (name, a.shape, n)
            out += a.tobytes()
    if len(out) % 64:
        out += bytes(64 - len(out) % 64)
    end = len(out)
    offs += [end] * N_EMPTY_TRAILING
    struct.pack_into('<%dI' % len(offs), out, TABLE_OFF, *offs)
    open(path, 'wb').write(bytes(out))
    return end
