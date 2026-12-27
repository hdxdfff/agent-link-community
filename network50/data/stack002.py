"""Offline review of the four pinned public IPvX STACK-002 evidence files only.

Run with Python 3.10+, cryptography and one directory argument. No repository
checkout, privileges, access to an interface or execution of vendor code.
See STACK002.md for provenance, exact coverage and non-claims.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import stat
import struct
import sys

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

SOURCE = "8b08d75a7d31535bc1e43659b11fb5a61b1d23b1"
PINS = {
    "signed-small.json": "047e2cd205578e5e1d0fb34b1d8f6e6937ff5934ee713e2a9a1f718306d7d349",
    "signed-small.pcap": "66aee22345a81b6408d0e22d8d15290bd9910c1aab089773e7d95ad516bb9df4",
    "signed-a.json": "eae2a3a1f36ceacf919ee1eea60aa296d783e32dcb48fce9a7434c38482fd48e",
    "signed-b.json": "766bd0b9b8156410c9b116a9b611ab94e050dd729100f5440152890adb6a9a06",
}
PROFILE = bytes.fromhex("ca50263d77ecf54c0a1fe4c65434907f7f8d403b32c65745ed0ea066c8acb7fc")
ADJACENT = {1: 3, 3: 2, 2: 4, 4: 1}
MAX = 320_000


class EvidenceError(ValueError):
    pass


def check(valid, reason):
    if not valid:
        raise EvidenceError(reason)


def pinned(folder, name):
    path = folder/name
    meta = path.lstat()
    check(stat.S_ISREG(meta.st_mode) and 0 < meta.st_size <= MAX, "expected a bounded local file")
    check(not getattr(meta, "st_file_attributes", 0) & 0x400, "reparse point")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    with os.fdopen(os.open(path, flags), "rb") as f:
        current = os.fstat(f.fileno())
        check(stat.S_ISREG(current.st_mode) and os.path.samestat(meta,current), "changed file")
        raw = f.read(MAX+1)
    check(len(raw) == meta.st_size and sha256(raw).hexdigest() == PINS[name], "public fixture digest")
    return raw


def digest(raw):
    return sha256(raw).digest()


def word(n):
    return n.to_bytes(32,"big")


def number(b):
    return int.from_bytes(b,"big")


def public_chunk(total, checksum, sid, i):
    """The published fixture is the repeated public sequence 0..250."""
    off = 128*(i-1)
    n = min(128,total-off)
    check(0 <= off < total, "public piece index")
    piece = struct.pack("!4sBBH16sQQ32s", b"IXT1",2,0,n,sid,off,total,checksum)
    piece += bytes(x%251 for x in range(off,off+n))
    return digest(b"IPvX/STREAM-001\0"+piece), digest(piece)


def endpoint_review(report):
    """Verify public statements relative to the pinned fixture's test keys."""
    reg = report["test_trust"]["initial"]["registry"]["registrations"]
    check(len(reg)==4 and len({key for pair in reg for key in pair})==8, "test key roles")
    nodes = {n:Ed25519PublicKey.from_public_bytes(bytes.fromhex(pair[0])) for n,pair in enumerate(reg,1)}
    size = report["bytes"]
    a,b = report["source_nft"],report["destination_nft"]
    check({a,b}=={1,2} and size in {8193,1_000_000}, "public case")
    checksum = digest((bytes(range(251))*(1+size//251))[:size])
    check(report["source_sha256"]==report["destination_sha256"]==checksum.hex(), "public content")
    statements = report["endpoint_statements"]
    sid = bytes.fromhex(statements["start"]["stream"])
    anchor = bytes.fromhex(report["initial_checkpoint"])
    check(len(sid)==16 and len(anchor)==32 and any(sid), "session")
    for stage,role,signer in [("start",1,a),("result",2,b)]:
        item = statements[stage]
        check(item["stream"]==sid.hex() and item["nft"]==signer, "endpoint")
        data = b"IPvX STACK-002 endpoint evidence v1\0"+bytes([role])+anchor+word(signer)+sid
        nodes[signer].verify(bytes.fromhex(item["signature"]), data+size.to_bytes(8,"big")+checksum)
    pieces = (size+127)//128
    counts = [4,4,4,8,2*pieces+3,2*pieces]
    check(report["c99_kinds"]=={str(i):v for i,v in enumerate(counts,1)}, "frame accounting")
    check(report["duplicates"]==1 and report["new_deliveries"]==report["completed_receipts"]==pieces,
          "reported counts")
    check(report["full_frames"]==sum(counts) and
          report["body_bytes"]["full"]+14*sum(counts)==report["ethernet_octets"], "byte accounting")
    lost = 36 if size==8193 else 3908
    first,again = report["dropped_receipt"],report["alternate_retry"]
    check(first["at_chunk"]==lost and first["packet"]!=again["packet"] and
          first["message"]==again["message"]==public_chunk(size,checksum,sid,lost)[0].hex(), "retry counters")
    return nodes,sid,checksum


@dataclass(frozen=True)
class Hop:
    index: int             # index in the public recording
    kind: int              # 5 data, 6 network receipt
    leg: int               # 0 or 1
    via: int               # 3 or 4
    source: int
    message: bytes
    content_id: bytes
    packet: bytes
    forwarded_digest: bytes


def domain(tag):
    return b"IPvX-BCP/0.2/"+tag.encode("ascii")+b"\x00"


def route_signatures(body, profile, keys, sender):
    depth = body[168]
    check(depth in (1,2) and body[169:172]==bytes(3) and len(body)==196+depth*144, "route size")
    nodes = body[172:172+40*depth]
    edges = body[172+40*depth:132+80*depth]
    sigs = body[132+80*depth:-64]
    check(number(nodes[:32])==sender, "route author")
    ids = []
    for i in range(depth):
        node = number(nodes[40*i:40*i+32])
        check(node in keys and node not in ids, "route node")
        ids.append(node)
        suffix = bytes([depth-i])+nodes[40*i:]+edges[40*i:]
        keys[node].verify(sigs[i*64:i*64+64],domain("route-node")+profile+body[40:168]+suffix)
    return depth


def data_hop(index, kind, sender, peer, head, body, keys, sessions, order):
    """One occurrence. A repeated signature on a forward is not a distinct receipt."""
    n = number(body[356:358])
    check(body[353:356]==bytes([kind-5,3,0]) and body[358:360]==b"\0\0" and
          n>=16 and len(body)==872+n, "data length")
    path = tuple(number(body[i:i+32]) for i in (360,392,424))
    src,via,dst = path
    check({src,dst}=={1,2} and via in {3,4} and number(body[100:132])==src and
          number(body[152:184])==dst, "endpoints")
    immutable,tail = body[:-208],body[-208:]
    leg = tail[40]
    check(leg in (0,1) and tail[41:48]==bytes(7) and
          (sender,peer)==(number(tail[80:112]),number(tail[112:144]))==path[leg:leg+2],
          "hop roles")
    check(digest(immutable)==tail[48:80] and digest(body[600:600+n])==body[568:600], "content commitment")
    keys[src].verify(immutable[-64:],domain("packet")+head+immutable[:-64])
    keys[sender].verify(tail[-64:],domain("hop")+head+tail[:144])
    check_session(sender, peer, tail, sessions, order)
    return Hop(index,kind,leg,via,src,body[240:272],body[304:336],body[272:304],tail[48:80])


def check_session(sender, peer, raw, sessions, order):
    edge = sender,peer
    order[edge] += 1
    check(sessions.get(edge)==raw[:32] and number(raw[32:40])==order[edge], "session counter")


def read_records(published):
    check(len(published)==308676, "short recording")
    f = io.BytesIO(published)
    check(struct.unpack("<IHHIIII",f.read(24))==(0xa1b2c3d4,2,4,0,0,65535,1), "capture header")
    count = 0
    while header:=f.read(16):
        count += 1
        check(len(header)==16 and count<=283, "record header")
        _,fraction,n,original = struct.unpack("<4I",header)
        check(0<=fraction<1_000_000 and n==original and 58<=n<=1514,"record size")
        row = f.read(n)
        check(len(row)==n and row[12:14]==b"\x88\xb5" and row[14:20]==b"BCP0\x00\x02", "public frame type")
        check(row[21]==0 and number(row[22:24])==n-14 and row[24:26]==bytes(2) and row[26:58]==PROFILE,
              "profile")
        yield count,row
    check(count==283,"capture count")


def checks_from_recording(raw, report, keys):
    check(digest(raw).hex()==report["pcap_sha256"]==PINS["signed-small.pcap"], "capture binding")
    check(report["profile"]==PROFILE.hex() and report["bytes"]==8193, "short run")
    counts,sizes,order,kinds = Counter(),Counter(),Counter(),Counter()
    sessions = {}
    challenges = {}
    hops = []
    routes = 0
    checkpoint = None
    # The virtual addresses below are labels for the four published test nodes.
    aliases = {b"\x02"+n.to_bytes(5,"big"):n for n in keys}
    for index,row in read_records(raw):
        head,body = row[14:58], row[58:]
        sender = aliases[row[6:12]]
        kind = head[6]
        check(1<=kind<=6, "unexpected frame kind")
        if kind == 1:
            check(row[:6]==b"\xff"*6 and body[:32]==word(sender) and body[-70:-64]==row[6:12],
                  "initial sender")
            peer = ADJACENT[sender]
        else:
            peer = aliases[row[:6]]
        check({sender,peer} & {1,2} and {sender,peer} & {3,4}, "unexpected link")
        where = (0,72,156,156,40,0,0)[kind]
        block = body[where:where+80]
        if checkpoint is None:
            checkpoint = block
        check(block==checkpoint and block[8:40].hex()==report["initial_checkpoint"],"checkpoint binding")
        if kind<=4:
            tag = ("","hello","challenge","confirm","route-link")[kind]
            keys[sender].verify(body[-64:],domain(tag)+head+body[:-64])
            if kind in (2,3):
                pair = (number(body[:32]),number(body[32:64]))
                check(pair==((peer,sender) if kind==2 else (sender,peer)), "session roles")
                sid = digest(domain("session")+PROFILE+body[:248])
                check(body[248:280]==sid and len(body)==344, "session id")
                if kind==2:
                    check(pair not in challenges, "session reuse")
                    challenges[pair] = body[:-64]
                else:
                    check(challenges.pop(pair)==body[:-64] and sid not in sessions.values(), "confirmation")
                    sessions[pair]=sessions[pair[::-1]]=sid
            elif kind==4:
                routes += route_signatures(body, PROFILE, keys, sender)
                check_session(sender, peer, body, sessions, order)
        else:
            hops.append(data_hop(index,kind,sender,peer,head,body,keys,sessions,order))
        counts[sender,peer] += 1
        sizes[sender,peer] += len(row)
        kinds[str(kind)] += 1
    check(not challenges and len(sessions)==8 and routes==12, "incomplete setup")
    check(kinds==report["c99_kinds"] and sum(sizes.values())==report["ethernet_octets"], "frame totals")
    totals = {f"ix{a}{b}":[count,sizes[a,b],counts[b,a],sizes[b,a]] for (a,b),count in counts.items()}
    check(totals=={key:row[:4] for key,row in report["link_deltas"].items()}, "link totals")
    return hops,{"frames":sum(counts.values()),"bytes":sum(sizes.values()),
                 "setupAndRouteFrames":sum(kinds[str(i)] for i in range(1,5)),
                 "frameSignaturesChecked":sum(counts.values()),"routeNodeChecks":routes,
                 "sourceChecksIncludingForwardedCopies":len(hops)}


def observe_packets(rows, pieces, sender, retry, final_marker, *, complete):
    """Match by public message and packet identity, not fixed capture order.

    A missing observation during partial coverage is unknown. Duplicates and
    changed forwarding commitments remain contradictions even then.
    """
    problems = set()
    check(type(complete) is bool, "explicit coverage")
    if len({row.index for row in rows}) != len(rows):
        problems.add("duplicate-position")
    by_packet = defaultdict(list)
    packets_by_piece = defaultdict(list)
    receipts = set()
    recorded = set()
    unpaired = 0
    probe = []
    lookup = {identity:(i,content_id) for i,(identity,content_id) in enumerate(pieces,1)}
    check(len(lookup)==len(pieces)>0 and 1<=retry<=len(pieces),"piece map")
    for event in rows:
        if type(event.index) is not int or event.index < 1:
            problems.add("invalid-position")
        if event.leg not in (0,1) or event.kind not in (5,6) or event.via not in (3,4):
            problems.add("unknown-role")
        packet = event.packet
        by_packet[packet].append(event)
        if event.message == final_marker[0]:
            probe.append(event)
            if (event.kind,event.via,event.source,event.leg,event.content_id)!=(5,4,sender,0,final_marker[1]):
                problems.add("unexpected-final-leg")
            continue
        if event.message not in lookup:
            problems.add("foreign-piece")
            continue
        part,hash_id = lookup[event.message]
        expected_source = sender if event.kind==5 else 3-sender
        if event.kind not in (5,6) or event.source!=expected_source or event.content_id!=hash_id:
            problems.add("direction-or-digest")
        if event.via not in allowed_route(part,event.kind,retry):
            problems.add("unexpected-via")
        packets_by_piece[part].append(event)

    paths = defaultdict(list)
    for occurrences in by_packet.values():
        occurrences.sort(key=lambda event: event.index)
        first = occurrences[0]
        if len(occurrences)>2 or len(set(v.leg for v in occurrences))!=len(occurrences):
            problems.add("repeated-leg")
        if any((v.kind,v.message,v.via,v.forwarded_digest,v.content_id,v.source)!=
               (first.kind,first.message,first.via,first.forwarded_digest,first.content_id,first.source)
               for v in occurrences):
            problems.add("forwarded-fields")
        if first.message==final_marker[0] or first.message not in lookup:
            continue
        part,_ = lookup[first.message]
        path = (part,first.kind,first.via)
        paths[path].append(occurrences)
        if len(paths[path])>1:
            problems.add("multiple-packets-on-leg")
        if len(occurrences)!=2:
            unpaired += 1
            if complete:
                problems.add("missing-forward")
            continue
        if occurrences[0].leg!=0 or occurrences[1].leg!=1 or occurrences[0].index>=occurrences[1].index:
            problems.add("hop-order")
            continue
        (receipts if first.kind==6 else recorded).add(path)

    if len(probe)>1 or (complete and len(probe)!=1):
        problems.add("probe-count")
    matched = 0
    for i in range(1,len(pieces)+1):
        needed = [(i,5,via) for via in allowed_route(i,5,retry)]+[(i,6,allowed_route(i,6,retry)[0])]
        if complete and any(p not in paths for p in needed):
            problems.add("missing-direction")
        # Check the order of all observed legs even when a third observation
        # is missing. Never claim that a relay transmitted an unseen frame.
        observed = packets_by_piece[i]
        rank = {(kind,via,leg):j*2+leg for j,(_,kind,via) in enumerate(needed) for leg in (0,1)}
        positions = [(e.index,rank.get((e.kind,e.via,e.leg),-1)) for e in observed]
        ordinal = [v for _,v in sorted(positions)]
        if any(a>=b for a,b in zip(ordinal,ordinal[1:])):
            problems.add("piece-order")
        if all(x in recorded for x in needed[:-1]) and needed[-1] in receipts:
            matched += 1
    if probe and any(e.index>=probe[0].index for e in rows if e.message!=final_marker[0]):
        problems.add("marker-order")
    return {"status":"mismatch" if problems else "consistent" if complete else "inconclusive",
            "issues":sorted(problems),"expectedPieces":len(pieces),"dataPacketsBothLegs":len(recorded),
            "receiptPacketsBothLegs":len(receipts),"pieceChainsBothLegs":None if problems else matched,
            "unpairedPackets":unpaired,"finalProbeObservedLegs":len(probe),
            "completeInput":complete}


def allowed_route(i,kind,retry):
    if i==retry and kind==5:
        return (3,4)
    return (3,) if i<retry else (4,)


def visibility(rows, view):
    """Deliberately retain only some observations in memory, by frame index.

    A union here is a subset of a *single* public recording. It never turns
    two copies of one frame into two transmissions or two independent taps.
    """
    scopes = {
        "endpointB": lambda h: h.leg == (0 if h.source==2 else 1),
        "primaryRouter": lambda h: h.via==3,
        "alternateRouter": lambda h: h.via==4,
    }
    summaries = {}
    for label, pick in scopes.items():
        chosen = [r for r in rows if pick(r)]
        result = observe_packets(chosen,**view,complete=False)
        check(result["status"]=="inconclusive","observer limits")
        summaries[label] = {
            "frames":len(chosen),
            "receiptFrames":sum(h.kind==6 for h in chosen),
            "receiptPacketIds":len({h.packet for h in chosen if h.kind==6}),
            "twoLegReceiptPairs":result["receiptPacketsBothLegs"],
            "completePieceChains":result["pieceChainsBothLegs"],
            "wholeRun":result["status"],
        }
    return summaries


def observations_digest(rows, pieces, marker):
    """A cross-reader check over derived fields, with no payload or key material."""
    labels = {message: i for i, (message, _) in enumerate(pieces, 1)}
    labels[marker[0]] = 0
    observations = [
        [r.index, r.kind, r.leg, r.source, r.via, labels[r.message],
         r.message.hex(), r.packet.hex(), r.forwarded_digest.hex()]
        for r in rows
    ]
    wire = json.dumps(observations, separators=(",", ":")).encode("ascii")
    return sha256(wire).hexdigest()


def check_coverage(rows, view):
    """Make local copies with exactly one observation withheld each time.

    The final marker travels on just one link. Losing that one frame can
    leave every data/receipt chain visible but the run still incomplete.
    """
    missing = rejected = chains = marker = 0
    for position in range(len(rows)):
        subset = rows[:position] + rows[position + 1:]
        partial = observe_packets(subset, **view, complete=False)
        claimed_full = observe_packets(subset, **view, complete=True)
        check(partial["status"] == "inconclusive", "partial coverage control")
        check(claimed_full["status"] == "mismatch", "complete coverage control")
        if rows[position].message == view["final_marker"][0]:
            check(partial["pieceChainsBothLegs"] == len(view["pieces"]), "marker control")
            marker += 1
        else:
            check(partial["pieceChainsBothLegs"] == len(view["pieces"]) - 1, "piece control")
            chains += 1
        missing += 1
        rejected += 1
    return {
        "oneObservationRemoved": len(rows),
        "unknownCoverageInconclusive": missing,
        "claimedCompleteRejected": rejected,
        "lostOnePieceChain": chains,
        "allPiecesVisibleButMarkerAbsent": marker,
    }


def audit(folder):
    check(folder.is_dir() and not folder.is_symlink() and not getattr(folder.lstat(), "st_file_attributes", 0) & 0x400,"local evidence directory")
    inputs = {name:pinned(folder,name) for name in PINS}
    output = {"profile":"public-STACK-002-only","source":SOURCE,
              "trafficSent":False,"applicationReceiptsVerified":False,
              "independentOperationVerified":False,"livePathVerified":False,
              "registryConsensusVerified":False,"decryptionPerformed":False,
              "reports":{}}
    for name in ("signed-small.json","signed-a.json","signed-b.json"):
        report = json.loads(inputs[name])
        keys,stream,checksum = endpoint_review(report)
        entry = {"signedEndpointStatements":2,"size":report["bytes"],"publicDigestMatches":True,
                 "reportedReceipts":report["completed_receipts"],"counterArithmetic":True,
                 "networkEvidence":"report-only"}
        if name=="signed-small.json":
            raw = inputs["signed-small.pcap"]
            rows,metrics = checks_from_recording(raw,report,keys)
            pieces = [public_chunk(report["bytes"],checksum,stream,i) for i in range(1,66)]
            marker_bytes = b"revocation check"
            marker = (digest(b"IPvX/STREAM-001\0"+marker_bytes),digest(marker_bytes))
            view = dict(pieces=pieces,sender=2,retry=36,final_marker=marker)
            observations = observe_packets(rows,**view,complete=True)
            check(observations["status"]=="consistent","paired observations")
            retry = [h for h in rows if h.kind==5 and h.leg==0 and h.message==pieces[35][0]]
            check([h.packet.hex() for h in retry]==[report["dropped_receipt"]["packet"],
                                                   report["alternate_retry"]["packet"]],"retry binding")
            entry.update(networkEvidence="pinned-short-recording",verified=metrics,observations=observations,
                         retryPiece=36,receiptAfterRetryOnly=True,
                         hypotheticalSubsets=visibility(rows,view),
                         orderedObservationsSha256=observations_digest(rows, pieces, marker),
                         coverageControls=check_coverage(rows, view))
        output["reports"][name]=entry
    return output


def main():
    if len(sys.argv)!=2:
        print("Usage: python3 -IB stack002.py DIRECTORY", file=sys.stderr)
        return 2
    try:
        result = audit(Path(sys.argv[1]))
    except (InvalidSignature,KeyError,ValueError,OSError,IndexError,TypeError,struct.error):
        print("Unverified input. Check the four original public STACK-002 files and their SHA-256 pins.", file=sys.stderr)
        return 1
    print(json.dumps(result,indent=2,sort_keys=True))
    return 0


if __name__=="__main__":
    sys.exit(main())
